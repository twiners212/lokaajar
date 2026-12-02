import crypto from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { withTenantContext } from "../../src/db";
import { students } from "../../src/db/schema";
import { generateUuidV7 } from "../../src/lib/uuid";
import {
  cleanupE2eFixtures,
  ensureE2eDatabaseReady,
  ensureIsolatedE2eEnv,
  readPersistedAttemptState,
} from "./helpers/e2e-db";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";

interface ProvisionedExamFixtures {
  tenantId: string;
  adminEmail: string;
  adminPassword: string;
  studentId: string;
  studentName: string;
  studentNisSecret: string;
  sessionId: string;
  sessionCode: string;
  activeToken: string;
  pin: string;
}

function extractCookieHeader(setCookies: string[]): string {
  return setCookies
    .map((header) => header.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.includes("="))
    .join("; ");
}

async function apiPostJson<T>(
  path: string,
  body: unknown,
  cookie?: string
): Promise<{ status: number; json: T; setCookies: string[] }> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as T;
  const setCookies = response.headers.getSetCookie();
  return { status: response.status, json, setCookies };
}

async function provisionExamFixtures(runSuffix: string): Promise<ProvisionedExamFixtures> {
  const adminEmail = `e2e-proctor-${runSuffix}@test.lokaajar.id`;
  const adminPassword = "StrongPassword!2026";
  const pin = "4821";
  const studentName = `Alya E2E ${runSuffix}`;
  const studentNisSecret = `NIS-E2E-RAHASIA-${runSuffix}`;

  const reg = await apiPostJson<{
    ok: boolean;
    data: {
      tenant: { id: string };
      user: { id: string };
      academic_year: { id: string };
    };
  }>("/api/v1/tenants/register", {
    institution_name: `SMP E2E Ujian ${runSuffix}`,
    institution_type: "SEKOLAH",
    levels: ["SMP"],
    admin_name: "Pengawas E2E",
    admin_email: adminEmail,
    password: adminPassword,
    initial_roles: ["TEACHER", "PROCTOR"],
  });
  if (reg.status !== 201 || !reg.json.ok) {
    throw new Error(`Failed to register tenant: status=${reg.status}`);
  }

  const tenantId = reg.json.data.tenant.id;
  const adminUserId = reg.json.data.user.id;
  const academicYearId = reg.json.data.academic_year.id;
  const staffCookie = extractCookieHeader(reg.setCookies);

  const clsRes = await apiPostJson<{
    ok: boolean;
    data: { classroom: { id: string } };
  }>(
    "/api/v1/classrooms",
    {
      academic_year_id: academicYearId,
      name: "VIII E2E",
      grade_level: "8",
      phase: "D",
    },
    staffCookie
  );
  if (clsRes.status !== 201) {
    throw new Error(`Failed to create classroom: status=${clsRes.status}`);
  }
  const classroomId = clsRes.json.data.classroom.id;

  const subRes = await apiPostJson<{
    ok: boolean;
    data: { subject: { id: string } };
  }>(
    "/api/v1/subjects",
    {
      code: "IPA8",
      name: "IPA Kelas 8",
      default_kktp: 75,
    },
    staffCookie
  );
  if (subRes.status !== 201) {
    throw new Error(`Failed to create subject: status=${subRes.status}`);
  }
  const subjectId = subRes.json.data.subject.id;

  const studentId = generateUuidV7();
  await withTenantContext(tenantId, async (tx) => {
    await tx.insert(students).values({
      id: studentId,
      tenant_id: tenantId,
      classroom_id: classroomId,
      full_name: studentName,
      student_number: studentNisSecret,
      gender: "P",
      is_active: true,
    });
  });

  const evRes = await apiPostJson<{
    ok: boolean;
    data: { exam_event: { id: string } };
  }>(
    "/api/v1/exam-events",
    {
      title: "PTS Genap E2E 2026/2027",
      start_date: "2026-12-01",
      end_date: "2026-12-15",
      status: "ACTIVE",
    },
    staffCookie
  );
  if (evRes.status !== 201) {
    throw new Error(`Failed to create exam event: status=${evRes.status}`);
  }
  const examEventId = evRes.json.data.exam_event.id;

  const switchRes = await apiPostJson<{ ok: boolean }>(
    "/api/v1/auth/switch-role",
    { role: "TEACHER" },
    staffCookie
  );
  if (switchRes.status !== 200) {
    throw new Error(`Failed to switch role to TEACHER: status=${switchRes.status}`);
  }

  const bankRes = await apiPostJson<{
    ok: boolean;
    data: { question_bank: { id: string } };
  }>(
    "/api/v1/question-banks",
    {
      subject_id: subjectId,
      title: `Bank Soal E2E ${runSuffix}`,
      grade_phase: "D",
    },
    staffCookie
  );
  if (bankRes.status !== 201) {
    throw new Error(`Failed to create question bank: status=${bankRes.status}`);
  }
  const bankId = bankRes.json.data.question_bank.id;

  const questionPayloads = [
    {
      question_type: "MCQ",
      topic_tag: "Sistem Gerak",
      difficulty_label: "EASY",
      weight: 2,
      stem_html: "<p>Sendi pada siku manusia termasuk sendi?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Peluru</p>" },
          { key: "B", label_html: "<p>Engsel</p>" },
          { key: "C", label_html: "<p>Putar</p>" },
          { key: "D", label_html: "<p>Geser</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
      rubric_text: "RUBRIK_RAHASIA_MCQ_1",
    },
    {
      question_type: "MCQ",
      topic_tag: "Sistem Pernapasan",
      difficulty_label: "EASY",
      weight: 2,
      stem_html: "<p>Pertukaran oksigen dan karbon dioksida terjadi di?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Trakea</p>" },
          { key: "B", label_html: "<p>Bronkus</p>" },
          { key: "C", label_html: "<p>Alveolus</p>" },
          { key: "D", label_html: "<p>Laring</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "C" },
      rubric_text: "RUBRIK_RAHASIA_MCQ_2",
    },
    {
      question_type: "SHORT_ANSWER",
      topic_tag: "Fotosintesis",
      difficulty_label: "MEDIUM",
      weight: 3,
      stem_html: "<p>Organel tempat berlangsungnya fotosintesis pada tumbuhan?</p>",
      options_json: { type: "SHORT_ANSWER", case_sensitive: false },
      answer_key_json: {
        type: "SHORT_ANSWER",
        accepted_answers: ["Kloroplas", "RAHASIA_KLOROPLAS"],
        case_sensitive: false,
      },
      rubric_text: "RUBRIK_RAHASIA_SHORT",
    },
    {
      question_type: "MATCHING",
      topic_tag: "Organ Tubuh",
      difficulty_label: "MEDIUM",
      weight: 4,
      stem_html: "<p>Pasangkan organ tubuh dengan fungsi utamanya.</p>",
      options_json: {
        type: "MATCHING",
        pairs: [
          {
            pair_id: "p1",
            premise_html: "<p>Ginjal</p>",
            response_html: "<p>Menyaring darah</p>",
          },
          {
            pair_id: "p2",
            premise_html: "<p>Hati</p>",
            response_html: "<p>Menawarkan racun</p>",
          },
        ],
      },
      answer_key_json: {
        type: "MATCHING",
        correct_pairs: [
          {
            pair_id: "p1",
            premise_html: "<p>Ginjal</p>",
            response_html: "<p>Menyaring darah</p>",
          },
          {
            pair_id: "p2",
            premise_html: "<p>Hati</p>",
            response_html: "<p>Menawarkan racun</p>",
          },
        ],
      },
      rubric_text: "RUBRIK_RAHASIA_MATCHING",
    },
    {
      question_type: "ESSAY",
      topic_tag: "Ekologi",
      difficulty_label: "HARD",
      weight: 5,
      stem_html: "<p>Jelaskan dampak pencemaran air bagi ekosistem sungai.</p>",
      options_json: { type: "ESSAY", max_words: 200 },
      answer_key_json: {
        type: "ESSAY",
        sample_answer: "CONTOH_JAWABAN_RAHASIA_ESAI",
      },
      rubric_text: "RUBRIK_RAHASIA_ESSAY",
    },
  ];

  for (const qPayload of questionPayloads) {
    const qRes = await apiPostJson<{ ok: boolean }>(
      `/api/v1/question-banks/${bankId}/questions`,
      qPayload,
      staffCookie
    );
    if (qRes.status !== 201) {
      throw new Error(`Failed to create question: status=${qRes.status}`);
    }
  }

  const sessionRes = await apiPostJson<{
    ok: boolean;
    data: { exam_session: { id: string } };
  }>(
    "/api/v1/exam-sessions",
    {
      exam_event_id: examEventId,
      classroom_id: classroomId,
      subject_id: subjectId,
      question_bank_id: bankId,
      proctor_id: adminUserId,
      title: `PTS IPA E2E ${runSuffix}`,
      room_label: "Ruang E2E 01",
      pin,
      duration_minutes: 45,
      grace_window_sec: 45,
      strict_mode: true,
      max_strikes: 3,
      shuffle_questions: false,
      shuffle_options: false,
      show_score_to_student: true,
    },
    staffCookie
  );
  if (sessionRes.status !== 201) {
    throw new Error(`Failed to create exam session: status=${sessionRes.status}`);
  }
  const sessionId = sessionRes.json.data.exam_session.id;

  const publishRes = await apiPostJson<{
    ok: boolean;
    data: {
      exam_session: {
        session_code: string;
        active_token: string;
        question_count: number;
      };
    };
  }>(`/api/v1/exam-sessions/${sessionId}/publish`, {}, staffCookie);
  if (publishRes.status !== 200) {
    throw new Error(`Failed to publish exam session: status=${publishRes.status}`);
  }

  return {
    tenantId,
    adminEmail,
    adminPassword,
    studentId,
    studentName,
    studentNisSecret,
    sessionId,
    sessionCode: publishRes.json.data.exam_session.session_code,
    activeToken: publishRes.json.data.exam_session.active_token,
    pin,
  };
}

async function answerVisibleQuestion(page: Page, questionNumber: number): Promise<void> {
  const mcqOptionB = page.getByTestId("mcq-option-B");
  if (await mcqOptionB.isVisible().catch(() => false)) {
    if (questionNumber === 1) {
      // Edit Q1 twice offline (A -> B) to verify monotonic client_seq persistence
      await page.getByTestId("mcq-option-A").click();
      await page.getByTestId("mcq-option-B").click();
    } else {
      await page.getByTestId("mcq-option-C").click();
    }
    return;
  }

  const shortInput = page.getByTestId("short-answer-input");
  if (await shortInput.isVisible().catch(() => false)) {
    await shortInput.fill("Kloroplas");
    return;
  }

  const matchingP1 = page.getByTestId("matching-select-p1");
  if (await matchingP1.isVisible().catch(() => false)) {
    await matchingP1.selectOption({ label: "Menyaring darah" });
    await page.getByTestId("matching-select-p2").selectOption({ label: "Menawarkan racun" });
    return;
  }

  const essayInput = page.getByTestId("essay-answer-input");
  if (await essayInput.isVisible().catch(() => false)) {
    await essayInput.fill("Pencemaran air menurunkan kadar oksigen terlarut dan merusak biota.");
    return;
  }

  throw new Error(`No supported question input visible on question ${questionNumber}`);
}

async function triggerHiddenVisibilityStrike(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as {
      __e2eVisibilityState?: DocumentVisibilityState;
      __e2eVisibilityPatched?: boolean;
    };
    if (!win.__e2eVisibilityPatched) {
      win.__e2eVisibilityState = "visible";
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => win.__e2eVisibilityState ?? "visible",
      });
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => win.__e2eVisibilityState === "hidden",
      });
      win.__e2eVisibilityPatched = true;
    }
    win.__e2eVisibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    win.__e2eVisibilityState = "visible";
  });
}

test.describe("TEST-004 Mobile E2E: Offline IndexedDB Persistence, Reload, Zero Key Leak & 3-Strike Proctor Unlock", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  let fixtures: ProvisionedExamFixtures;

  test.beforeAll(async () => {
    ensureIsolatedE2eEnv(BASE_URL);
    await ensureE2eDatabaseReady();

    const runSuffix = crypto.randomUUID().slice(0, 8);
    fixtures = await provisionExamFixtures(runSuffix);
    createdTenantIds.push(fixtures.tenantId);
    createdUserEmails.push(fixtures.adminEmail);
  });

  test.afterAll(async () => {
    const remaining = await cleanupE2eFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    expect(remaining.remainingTenants).toBe(0);
    expect(remaining.remainingUsers).toBe(0);
    expect(remaining.remainingSessions).toBe(0);
  });

  test("executes full mobile 375x812 offline exam, reload recovery, 3-strike lock, desktop proctor unlock & submit", async ({
    browser,
  }) => {
    const proctorContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const studentContext: BrowserContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });

    try {
      // Pre-authenticate desktop proctor before student enters /ruang-ujian
      const proctorPage = await proctorContext.newPage();
      await proctorPage.goto("/masuk");
      await proctorPage.locator("#signin-email").fill(fixtures.adminEmail);
      await proctorPage.locator("#signin-password").fill(fixtures.adminPassword);
      await proctorPage.getByRole("button", { name: /Masuk ke Ruang Kerja/i }).click();
      await proctorPage.waitForURL("**/beranda");

      const studentPage = await studentContext.newPage();

      // 1. Mobile Student Gate (/masuk-ujian) + Zero-PII & Zero-Key Leakage checks
      let lookupPayloadRaw = "";
      let joinPayloadRaw = "";
      let capturedAttemptId = "";

      studentPage.on("response", async (res) => {
        const url = res.url();
        if (url.includes("/api/v1/student/exam/lookup") && res.status() === 200) {
          lookupPayloadRaw = await res.text();
        } else if (url.includes("/api/v1/student/exam/join") && res.status() === 200) {
          joinPayloadRaw = await res.text();
        }
      });

      await studentPage.goto("/masuk-ujian");
      await expect(studentPage.getByTestId("exam-lookup-form")).toBeVisible();

      await studentPage.getByTestId("input-session-code").fill(fixtures.sessionCode);
      await studentPage.getByTestId("input-pin").fill(fixtures.pin);
      await studentPage.getByTestId("input-active-token").fill(fixtures.activeToken);
      await studentPage.getByTestId("btn-lookup-session").click();

      const studentOption = studentPage.locator(
        `[data-testid="student-option"][data-student-id="${fixtures.studentId}"]`
      );
      await expect(studentOption).toBeVisible();

      // Assert zero NIS/PII and zero answer key fields in /lookup response
      expect(lookupPayloadRaw).not.toBe("");
      expect(lookupPayloadRaw).not.toContain(fixtures.studentNisSecret);
      expect(lookupPayloadRaw).not.toContain("student_number");
      expect(lookupPayloadRaw).not.toContain("pin_hash");
      expect(lookupPayloadRaw).not.toContain("answer_key_json");
      expect(lookupPayloadRaw).not.toContain("rubric_text");

      const parsedLookup = JSON.parse(lookupPayloadRaw) as {
        data: { students: Array<Record<string, unknown>> };
      };
      expect(Object.keys(parsedLookup.data.students[0]!).sort()).toEqual(["full_name", "id"]);

      // Select student & confirm prep checklist
      await studentOption.click();
      await expect(studentPage.getByTestId("selected-student-chip")).toContainText(
        fixtures.studentName
      );
      await expect(studentPage.getByTestId("checkbox-prep-ready")).toBeChecked();

      await studentPage.getByTestId("btn-start-exam").click();
      await studentPage.waitForURL("**/ruang-ujian");

      // Assert zero answer-key / rubric / correctness leakage in /join response
      expect(joinPayloadRaw).not.toBe("");
      for (const forbiddenNeedle of [
        "answer_key_json",
        "rubric_text",
        "is_correct",
        "score_awarded",
        "RUBRIK_RAHASIA",
        "RAHASIA_KLOROPLAS",
        "CONTOH_JAWABAN_RAHASIA_ESAI",
      ]) {
        expect(joinPayloadRaw).not.toContain(forbiddenNeedle);
      }

      const parsedJoin = JSON.parse(joinPayloadRaw) as {
        data: { attempt_id: string; questions: Array<{ session_question_id: string }> };
      };
      capturedAttemptId = parsedJoin.data.attempt_id;
      const firstQuestionId = parsedJoin.data.questions[0]!.session_question_id;
      expect(parsedJoin.data.questions).toHaveLength(5);

      await expect(studentPage.getByTestId("sync-status-pill")).toHaveAttribute(
        "data-sync-state",
        "synced"
      );
      await expect(studentPage.getByTestId("sync-status-pill")).toContainText("Tersinkron");

      // 2. Go offline -> verify amber banner, answer 5 questions into IndexedDB
      await studentContext.setOffline(true);
      await expect(studentPage.getByTestId("sync-status-pill")).toHaveAttribute(
        "data-sync-state",
        "offline"
      );
      await expect(studentPage.getByTestId("sync-status-pill")).toContainText(
        "Tersimpan di HP — Menunggu Sinyal"
      );

      for (let qIdx = 1; qIdx <= 5; qIdx += 1) {
        await expect(studentPage.getByTestId("question-progress")).toContainText(
          `Soal ${qIdx} / 5`
        );
        await answerVisibleQuestion(studentPage, qIdx);
        if (qIdx < 5) {
          await studentPage.getByTestId("btn-next-question").click();
        }
      }

      await expect(studentPage.getByTestId("sync-status-pill")).toContainText(
        "Tersimpan di HP — Menunggu Sinyal (5 tertunda)"
      );

      // Confirm DB has 0 persisted answers while offline
      const beforeReconnectDb = await readPersistedAttemptState(
        fixtures.tenantId,
        capturedAttemptId
      );
      expect(beforeReconnectDb.answers).toHaveLength(0);

      // 3. Reload while blocking /sync to prove IndexedDB persistence across reload before server sync
      await studentPage.route("**/api/v1/student/exam/sync", (route) =>
        route.abort("internetdisconnected")
      );
      await studentContext.setOffline(false);
      await studentPage.reload({ waitUntil: "domcontentloaded" });
      await expect(studentPage.getByTestId("question-stem-card")).toBeVisible();

      // Still 5 pending in IndexedDB & 0 in DB after reload
      await expect(studentPage.getByTestId("sync-status-pill")).toContainText(
        "Tersimpan di HP — Menunggu Sinyal (5 tertunda)"
      );
      const afterReloadBeforeSyncDb = await readPersistedAttemptState(
        fixtures.tenantId,
        capturedAttemptId
      );
      expect(afterReloadBeforeSyncDb.answers).toHaveLength(0);

      // Verify question 5 essay answer survived reload in UI
      await expect(studentPage.getByTestId("essay-answer-input")).toHaveValue(
        "Pencemaran air menurunkan kadar oksigen terlarut dan merusak biota."
      );

      // 4. Restore network & trigger online flush -> verify Tersinkron + 5 DB rows idempotently
      await studentPage.unroute("**/api/v1/student/exam/sync");
      const flushSyncResponsePromise = studentPage.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/student/exam/sync") && res.request().method() === "POST"
      );
      await studentContext.setOffline(true);
      await studentContext.setOffline(false);

      const flushSyncRes = await flushSyncResponsePromise;
      expect(flushSyncRes.status()).toBe(200);

      await expect(studentPage.getByTestId("sync-status-pill")).toHaveAttribute(
        "data-sync-state",
        "synced"
      );
      await expect(studentPage.getByTestId("sync-status-pill")).toContainText("Tersinkron");

      const afterSyncDb = await readPersistedAttemptState(fixtures.tenantId, capturedAttemptId);
      expect(afterSyncDb.answers).toHaveLength(5);
      const q1Persisted = afterSyncDb.answers.find(
        (a) => a.session_question_id === firstQuestionId
      );
      expect(q1Persisted?.client_seq).toBe(2);
      expect(q1Persisted?.answer_payload).toEqual({ selected_key: "B" });

      // 5. Trigger 3 visibilitychange strikes with >1.5s gaps
      await triggerHiddenVisibilityStrike(studentPage);
      const strikeWarning = studentPage.getByTestId("strike-warning-modal");
      await expect(strikeWarning).toBeVisible();
      await expect(strikeWarning).toContainText("Peringatan Keluar Halaman (1/3)");
      await studentPage.getByTestId("btn-dismiss-strike-warning").click();
      await expect(strikeWarning).toBeHidden();

      await studentPage.waitForTimeout(1650);
      await triggerHiddenVisibilityStrike(studentPage);
      await expect(strikeWarning).toBeVisible();
      await expect(strikeWarning).toContainText("Peringatan Keluar Halaman (2/3)");
      await studentPage.getByTestId("btn-dismiss-strike-warning").click();
      await expect(strikeWarning).toBeHidden();

      await studentPage.waitForTimeout(1650);
      const lockedPollPromise = studentPage.waitForResponse(
        (res) => res.url().includes("/api/v1/student/exam/sync") && res.status() === 422,
        { timeout: 15_000 }
      );
      await triggerHiddenVisibilityStrike(studentPage);

      // Verify SCR-13B unbypassable red lock overlay & zero self-unlock/bypass buttons
      const lockOverlay = studentPage.getByTestId("strike-lock-overlay");
      await expect(lockOverlay).toBeVisible();
      await expect(lockOverlay).toContainText("Ujian Dikunci Sementara");
      await expect(lockOverlay).toContainText("Pelanggaran 3 / 3");
      await expect(lockOverlay.locator("button, a, [role='button']")).toHaveCount(0);

      // Verify sync while locked returns 422 EXAM_LOCKED
      const lockedSyncRes = await lockedPollPromise;
      expect(lockedSyncRes.status()).toBe(422);
      const lockedSyncBody = (await lockedSyncRes.json()) as { error: { code: string } };
      expect(lockedSyncBody.error.code).toBe("EXAM_LOCKED");

      // 6. Desktop Proctor Context (/ujian/[id]/pantau) unlocks the student
      await proctorPage.goto(`/ujian/${fixtures.sessionId}/pantau`);
      const actionRequiredPanel = proctorPage.getByTestId("proctor-action-required");
      await expect(actionRequiredPanel).toBeVisible();
      await expect(actionRequiredPanel).toContainText("Perlu Tindakan");
      await expect(actionRequiredPanel).toContainText(fixtures.studentName);

      const unlockBtn = proctorPage.getByTestId(`unlock-btn-${fixtures.studentId}`);
      await expect(unlockBtn).toContainText("Buka Kunci");
      await unlockBtn.click();

      await expect(actionRequiredPanel).toBeHidden();

      // 7. Student mobile browser auto-polls & unlocks back to IN_PROGRESS with 5 answers preserved
      await expect(lockOverlay).toBeHidden({ timeout: 15_000 });
      await expect(studentPage.getByTestId("question-stem-card")).toBeVisible();
      await expect(studentPage.getByTestId("essay-answer-input")).toHaveValue(
        "Pencemaran air menurunkan kadar oksigen terlarut dan merusak biota."
      );

      // Submit exam (Kumpulkan Ujian)
      await studentPage.getByTestId("btn-open-submit").click();
      await expect(studentPage.getByTestId("submit-confirm-dialog")).toBeVisible();
      await expect(studentPage.getByTestId("submit-confirm-dialog")).toContainText(
        "Terjawab 5 dari 5 soal"
      );

      await studentPage.getByTestId("btn-confirm-submit").click();
      await expect(studentPage.getByTestId("exam-submitted-screen")).toBeVisible();
      await expect(studentPage.getByTestId("exam-submitted-screen")).toContainText(
        "Ujian Berhasil Dikumpulkan"
      );

      const finalDb = await readPersistedAttemptState(fixtures.tenantId, capturedAttemptId);
      expect(finalDb.attempt?.status).toBe("SUBMITTED");
      expect(finalDb.attempt?.submission_reason).toBe("STUDENT");
      expect(finalDb.answers).toHaveLength(5);
    } finally {
      await studentContext.close();
      await proctorContext.close();
    }
  });
});
