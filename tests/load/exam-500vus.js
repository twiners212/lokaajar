/* global __ENV */
/**
 * TEST-007 — LokaAjar Concurrent Exam Load Test (k6)
 * References: `docs/TESTING_STRATEGY.md` (§3 TEST-007), `docs/PRODUCTION_READINESS.md` (PR-110),
 * `docs/API_CONTRACTS.md` (§2.5 & §2.6).
 *
 * Traffic Profile (Baseline MVP — Paket Sekolah Besar, 500 concurrent students + 10 proctors):
 *   1. `student_exam` (`ramping-vus`):
 *      - 2m ramp-up: 0 -> 500 VUs
 *      - 10m steady state: 500 VUs sending jittered 10-15s `POST /api/v1/student/exam/sync`
 *      - Final 60s wave: 500 VUs submitting once via `POST /api/v1/student/exam/submit`
 *   2. `proctor_monitor` (`constant-vus`):
 *      - 10 VUs polling `GET /api/v1/exam-sessions/:id/monitor` every 10s
 *
 * Pass Thresholds (`TEST-007` / `NFR-002`):
 *   - `http_req_failed`: rate < 0.001 (< 0.1%)
 *   - `POST /api/v1/student/exam/sync`: P95 <= 400 ms, P99 <= 1000 ms
 *   - `GET /api/v1/exam-sessions/:id/monitor`: P95 <= 500 ms
 *
 * Required Environment Variables (never hardcode production URLs or real credentials):
 *   - `BASE_URL`             Target origin (default: `http://localhost:3000`; use staging or local prod build targeting `lokaajar_test`)
 *   - `EXAM_SESSION_ID`      UUID of an OPEN exam session in the target test/staging database
 *   - `PROCTOR_COOKIE`       Full staff session Cookie header (e.g. `lokaajar.session_token=<value>`)
 *                            OR `PROCTOR_SESSION_TOKEN` (raw token value)
 *   - `STUDENT_TOKENS_FILE`  Path to a pre-seeded `.json` or `.csv` file with student session cookies/JWTs
 *                            (one distinct attempt per VU recommended so per-attempt 12 req/min limit is not shared)
 *     - JSON format: `[{ "cookie": "lokaajar_exam_session=<jwt>", "session_question_id": "<uuid>", "selected_key": "A" }]`
 *       or `[{ "token": "<jwt>", "session_question_id": "<uuid>" }]` or `["<jwt>", ...]`
 *     - CSV format (header optional): `cookie_or_token,session_question_id,selected_key`
 *   - `STUDENT_TOKENS_JSON`  Inline JSON array alternative to `STUDENT_TOKENS_FILE` for small smoke tests
 *
 * Optional Environment Variables:
 *   - `EXAM_QUESTION_ID`     Fallback `session_question_id` UUID if omitted in token entries
 *   - `STUDENT_VUS`          Peak student VUs (default: `500`)
 *   - `PROCTOR_VUS`          Constant proctor VUs (default: `10`)
 *   - `RAMP_UP_DURATION`     Ramp-up stage duration (default: `2m`)
 *   - `STEADY_DURATION`      Steady sync stage duration (default: `10m`)
 *   - `SUBMIT_WAVE_DURATION` Final submit wave duration (default: `60s`)
 *
 * Example:
 *   k6 run -e BASE_URL=http://localhost:3000 -e EXAM_SESSION_ID=<uuid> \
 *     -e PROCTOR_COOKIE="lokaajar.session_token=<token>" \
 *     -e STUDENT_TOKENS_FILE=./tmp-student-tokens.json tests/load/exam-500vus.js
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import { Trend } from "k6/metrics";
import exec from "k6/execution";

const BASE_URL = (__ENV.BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const EXAM_SESSION_ID = (__ENV.EXAM_SESSION_ID || "").trim();
const FALLBACK_QUESTION_ID = (__ENV.EXAM_QUESTION_ID || "").trim();

const STUDENT_VUS = Number.parseInt(__ENV.STUDENT_VUS || "500", 10);
const PROCTOR_VUS = Number.parseInt(__ENV.PROCTOR_VUS || "10", 10);
const RAMP_UP_DURATION = (__ENV.RAMP_UP_DURATION || "2m").trim();
const STEADY_DURATION = (__ENV.STEADY_DURATION || "10m").trim();
const SUBMIT_WAVE_DURATION = (__ENV.SUBMIT_WAVE_DURATION || "60s").trim();

const MCQ_KEYS = ["A", "B", "C", "D"];

function parseDurationToSeconds(raw, fallbackSeconds) {
  if (!raw || typeof raw !== "string") {
    return fallbackSeconds;
  }
  const tokenPattern = /(\d+(?:\.\d+)?)(ms|s|m|h)/gi;
  let totalSeconds = 0;
  let matched = false;
  let match = tokenPattern.exec(raw.trim());
  while (match !== null) {
    matched = true;
    const value = Number.parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === "ms") {
      totalSeconds += value / 1000;
    } else if (unit === "s") {
      totalSeconds += value;
    } else if (unit === "m") {
      totalSeconds += value * 60;
    } else if (unit === "h") {
      totalSeconds += value * 3600;
    }
    match = tokenPattern.exec(raw.trim());
  }
  return matched && totalSeconds > 0 ? Math.ceil(totalSeconds) : fallbackSeconds;
}

function normalizeStudentCookie(rawCookieOrToken) {
  const trimmed = String(rawCookieOrToken || "").trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.includes("=")) {
    return trimmed;
  }
  return `lokaajar_exam_session=${encodeURIComponent(trimmed)}`;
}

function normalizeProctorCookie() {
  const rawCookie = (__ENV.PROCTOR_COOKIE || "").trim();
  if (rawCookie) {
    return rawCookie.includes("=") ? rawCookie : `lokaajar.session_token=${rawCookie}`;
  }
  const rawToken = (__ENV.PROCTOR_SESSION_TOKEN || "").trim();
  if (rawToken) {
    return rawToken.includes("=") ? rawToken : `lokaajar.session_token=${rawToken}`;
  }
  return "";
}

function parseTokenEntriesFromText(rawText, filePathHint) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return [];
  }

  const isJson = filePathHint.toLowerCase().endsWith(".json") || trimmed.startsWith("[");
  if (isJson) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new Error("STUDENT_TOKENS JSON must be an array.");
    }
    return parsed
      .map((entry) => {
        if (typeof entry === "string") {
          return {
            cookieHeader: normalizeStudentCookie(entry),
            sessionQuestionId: FALLBACK_QUESTION_ID || null,
            selectedKey: "A",
          };
        }
        if (entry && typeof entry === "object") {
          const rawToken = entry.cookie || entry.exam_cookie || entry.token || entry.jwt || "";
          return {
            cookieHeader: normalizeStudentCookie(rawToken),
            sessionQuestionId:
              typeof entry.session_question_id === "string" && entry.session_question_id.trim()
                ? entry.session_question_id.trim()
                : FALLBACK_QUESTION_ID || null,
            selectedKey:
              typeof entry.selected_key === "string" && MCQ_KEYS.includes(entry.selected_key)
                ? entry.selected_key
                : "A",
          };
        }
        return null;
      })
      .filter((item) => item && item.cookieHeader.length > 0);
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const entries = [];
  for (let idx = 0; idx < lines.length; idx += 1) {
    const parts = lines[idx].split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
    const firstCol = parts[0] || "";
    if (
      idx === 0 &&
      (firstCol.toLowerCase() === "cookie" ||
        firstCol.toLowerCase() === "token" ||
        firstCol.toLowerCase() === "cookie_or_token")
    ) {
      continue;
    }
    const cookieHeader = normalizeStudentCookie(firstCol);
    if (!cookieHeader) {
      continue;
    }
    const sessionQuestionId =
      parts[1] && parts[1].length > 0 ? parts[1] : FALLBACK_QUESTION_ID || null;
    const selectedKey = parts[2] && MCQ_KEYS.includes(parts[2]) ? parts[2] : "A";
    entries.push({ cookieHeader, sessionQuestionId, selectedKey });
  }
  return entries;
}

const studentTokens = new SharedArray("student_exam_tokens", () => {
  const tokensFile = (__ENV.STUDENT_TOKENS_FILE || "").trim();
  if (tokensFile) {
    const rawContent = open(tokensFile);
    return parseTokenEntriesFromText(rawContent, tokensFile);
  }
  const inlineJson = (__ENV.STUDENT_TOKENS_JSON || "").trim();
  if (inlineJson) {
    return parseTokenEntriesFromText(inlineJson, "inline.json");
  }
  return [];
});

const rampUpSec = parseDurationToSeconds(RAMP_UP_DURATION, 120);
const steadySec = parseDurationToSeconds(STEADY_DURATION, 600);
const submitWaveSec = parseDurationToSeconds(SUBMIT_WAVE_DURATION, 60);
const totalScenarioSec = rampUpSec + steadySec + submitWaveSec;

const examSyncDurationMs = new Trend("exam_sync_duration_ms", true);
const examSubmitDurationMs = new Trend("exam_submit_duration_ms", true);
const examMonitorDurationMs = new Trend("exam_monitor_duration_ms", true);

export const options = {
  scenarios: {
    student_exam: {
      executor: "ramping-vus",
      exec: "studentExamFlow",
      startVUs: 0,
      stages: [
        { duration: RAMP_UP_DURATION, target: STUDENT_VUS },
        { duration: STEADY_DURATION, target: STUDENT_VUS },
        { duration: SUBMIT_WAVE_DURATION, target: STUDENT_VUS },
      ],
      gracefulRampDown: "10s",
    },
    proctor_monitor: {
      executor: "constant-vus",
      exec: "proctorMonitorFlow",
      vus: PROCTOR_VUS,
      duration: `${totalScenarioSec}s`,
      gracefulStop: "5s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.001"],
    "http_req_duration{endpoint:exam_sync}": ["p(95)<=400", "p(99)<=1000"],
    "http_req_duration{endpoint:exam_monitor}": ["p(95)<=500"],
    exam_sync_duration_ms: ["p(95)<=400", "p(99)<=1000"],
    exam_monitor_duration_ms: ["p(95)<=500"],
  },
};

function buildRequestId(prefix, vuId, seq) {
  const raw = `k6-${prefix}-${vuId}-${seq}-${Date.now()}`;
  return raw.slice(0, 64);
}

export function setup() {
  const proctorCookieHeader = normalizeProctorCookie();

  if (!EXAM_SESSION_ID) {
    throw new Error(
      "EXAM_SESSION_ID env var is required to poll GET /api/v1/exam-sessions/:id/monitor."
    );
  }
  if (!proctorCookieHeader) {
    throw new Error("PROCTOR_COOKIE or PROCTOR_SESSION_TOKEN env var is required.");
  }
  if (studentTokens.length === 0) {
    throw new Error(
      "No student cookies/tokens loaded. Provide STUDENT_TOKENS_FILE (.json or .csv) or STUDENT_TOKENS_JSON."
    );
  }

  return {
    baseUrl: BASE_URL,
    examSessionId: EXAM_SESSION_ID,
    proctorCookieHeader,
    startedAtMs: Date.now(),
    submitWindowStartMs: (rampUpSec + steadySec) * 1000,
    submitWaveSec,
  };
}

let clientSeq = 0;
let hasSubmitted = false;
let submitOffsetMs = -1;

export function studentExamFlow(data) {
  if (hasSubmitted) {
    sleep(5);
    return;
  }

  const vuIndex = Math.max(0, exec.vu.idInTest - 1);
  const student = studentTokens[vuIndex % studentTokens.length];

  if (submitOffsetMs < 0) {
    const spreadSeconds = Math.max(data.submitWaveSec - 5, 1);
    submitOffsetMs = Math.floor(Math.random() * spreadSeconds * 1000);
  }

  const nowMs = Date.now();
  const submitTriggerMs = data.startedAtMs + data.submitWindowStartMs + submitOffsetMs;

  if (nowMs >= submitTriggerMs) {
    clientSeq += 1;
    const answers = student.sessionQuestionId
      ? [
          {
            session_question_id: student.sessionQuestionId,
            client_seq: clientSeq,
            answer_payload: {
              selected_key: student.selectedKey || MCQ_KEYS[clientSeq % MCQ_KEYS.length],
            },
            is_flagged_unsure: false,
          },
        ]
      : [];

    const submitRes = http.post(
      `${data.baseUrl}/api/v1/student/exam/submit`,
      JSON.stringify({
        client_sent_at: new Date().toISOString(),
        answers,
        proctor_events: [],
      }),
      {
        headers: {
          "Content-Type": "application/json",
          Cookie: student.cookieHeader,
          "x-request-id": buildRequestId("submit", exec.vu.idInTest, clientSeq),
        },
        tags: { endpoint: "exam_submit" },
      }
    );

    examSubmitDurationMs.add(submitRes.timings.duration);
    check(submitRes, {
      "exam submit returns HTTP 200": (r) => r.status === 200,
      "exam submit body ok is true": (r) => {
        try {
          return JSON.parse(r.body).ok === true;
        } catch {
          return false;
        }
      },
    });

    hasSubmitted = true;
    sleep(5);
    return;
  }

  clientSeq += 1;
  const answers = student.sessionQuestionId
    ? [
        {
          session_question_id: student.sessionQuestionId,
          client_seq: clientSeq,
          answer_payload: {
            selected_key: MCQ_KEYS[(vuIndex + clientSeq) % MCQ_KEYS.length],
          },
          is_flagged_unsure: false,
        },
      ]
    : [];

  const syncRes = http.post(
    `${data.baseUrl}/api/v1/student/exam/sync`,
    JSON.stringify({
      client_sent_at: new Date().toISOString(),
      network_status: "ONLINE",
      is_away: false,
      answers,
      proctor_events: [],
    }),
    {
      headers: {
        "Content-Type": "application/json",
        Cookie: student.cookieHeader,
        "x-request-id": buildRequestId("sync", exec.vu.idInTest, clientSeq),
      },
      tags: { endpoint: "exam_sync" },
    }
  );

  examSyncDurationMs.add(syncRes.timings.duration);
  check(syncRes, {
    "exam sync returns HTTP 200": (r) => r.status === 200,
    "exam sync body ok is true": (r) => {
      try {
        return JSON.parse(r.body).ok === true;
      } catch {
        return false;
      }
    },
  });

  const jitterSec = 10 + Math.random() * 5;
  const remainingUntilSubmitSec = Math.max((submitTriggerMs - Date.now()) / 1000, 0.5);
  sleep(Math.min(jitterSec, remainingUntilSubmitSec));
}

export function proctorMonitorFlow(data) {
  const monitorRes = http.get(
    `${data.baseUrl}/api/v1/exam-sessions/${data.examSessionId}/monitor`,
    {
      headers: {
        Cookie: data.proctorCookieHeader,
        "x-request-id": buildRequestId("mon", exec.vu.idInTest, exec.vu.iterationInScenario),
      },
      tags: { endpoint: "exam_monitor" },
    }
  );

  examMonitorDurationMs.add(monitorRes.timings.duration);
  check(monitorRes, {
    "proctor monitor returns HTTP 200": (r) => r.status === 200,
    "proctor monitor body ok is true": (r) => {
      try {
        return JSON.parse(r.body).ok === true;
      } catch {
        return false;
      }
    },
  });

  sleep(10);
}
