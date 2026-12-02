import crypto from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { withTenantContext } from "../../src/db";
import { students } from "../../src/db/schema";
import { generateUuidV7 } from "../../src/lib/uuid";
import { ensureE2eDatabaseReady, ensureIsolatedE2eEnv } from "./helpers/e2e-db";
import { cleanupGameE2eFixtures, readPersistedGameState } from "./helpers/e2e-game-db";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";

interface ProvisionedGameFixtures {
  tenantId: string;
  adminEmail: string;
  adminPassword: string;
  classroomId: string;
  bankId: string;
  q1Id: string;
  q2Id: string;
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

async function provisionGameFixtures(runSuffix: string): Promise<ProvisionedGameFixtures> {
  const adminEmail = `e2e-game-${runSuffix}@test.lokaajar.id`;
  const adminPassword = "StrongPassword!2026";

  const reg = await apiPostJson<{
    ok: boolean;
    data: {
      tenant: { id: string };
      academic_year: { id: string };
    };
  }>("/api/v1/tenants/register", {
    institution_name: `SMP E2E Permainan ${runSuffix}`,
    institution_type: "SEKOLAH",
    levels: ["SMP"],
    admin_name: "Guru Admin E2E",
    admin_email: adminEmail,
    password: adminPassword,
    initial_roles: ["TEACHER"],
  });
  if (reg.status !== 201 || !reg.json.ok) {
    throw new Error(`Failed to register tenant: status=${reg.status}`);
  }

  const tenantId = reg.json.data.tenant.id;
  const academicYearId = reg.json.data.academic_year.id;
  const staffCookie = extractCookieHeader(reg.setCookies);

  const clsRes = await apiPostJson<{
    ok: boolean;
    data: { classroom: { id: string } };
  }>(
    "/api/v1/classrooms",
    {
      academic_year_id: academicYearId,
      name: "VIII Permainan E2E",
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
      name: "Ilmu Pengetahuan Alam",
      default_kktp: 75,
    },
    staffCookie
  );
  if (subRes.status !== 201) {
    throw new Error(`Failed to create subject: status=${subRes.status}`);
  }
  const subjectId = subRes.json.data.subject.id;

  await withTenantContext(tenantId, async (tx) => {
    await tx.insert(students).values([
      {
        id: generateUuidV7(),
        tenant_id: tenantId,
        classroom_id: classroomId,
        full_name: `Rafi E2E ${runSuffix}`,
        student_number: `NIS-G1-${runSuffix}`,
        gender: "L",
        is_active: true,
      },
      {
        id: generateUuidV7(),
        tenant_id: tenantId,
        classroom_id: classroomId,
        full_name: `Sinta E2E ${runSuffix}`,
        student_number: `NIS-G2-${runSuffix}`,
        gender: "P",
        is_active: true,
      },
    ]);
  });

  const switchToTeacher = await apiPostJson<{ ok: boolean }>(
    "/api/v1/auth/switch-role",
    { role: "TEACHER" },
    staffCookie
  );
  if (switchToTeacher.status !== 200) {
    throw new Error(`Failed to switch role to TEACHER: status=${switchToTeacher.status}`);
  }

  const bankRes = await apiPostJson<{
    ok: boolean;
    data: { question_bank: { id: string } };
  }>(
    "/api/v1/question-banks",
    {
      subject_id: subjectId,
      title: `Bank Soal Game E2E ${runSuffix}`,
      grade_phase: "D",
    },
    staffCookie
  );
  if (bankRes.status !== 201) {
    throw new Error(`Failed to create question bank: status=${bankRes.status}`);
  }
  const bankId = bankRes.json.data.question_bank.id;

  const q1Res = await apiPostJson<{
    ok: boolean;
    data: { question: { id: string } };
  }>(
    `/api/v1/question-banks/${bankId}/questions`,
    {
      question_type: "MCQ",
      topic_tag: "Fotosintesis",
      difficulty_label: "EASY",
      weight: 1,
      stem_html: "<p>Gas yang dilepaskan tumbuhan saat fotosintesis adalah?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Nitrogen</p>" },
          { key: "B", label_html: "<p>Oksigen</p>" },
          { key: "C", label_html: "<p>Karbon monoksida</p>" },
          { key: "D", label_html: "<p>Metana</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "B" },
    },
    staffCookie
  );
  if (q1Res.status !== 201) {
    throw new Error(`Failed to create Q1: status=${q1Res.status}`);
  }

  const q2Res = await apiPostJson<{
    ok: boolean;
    data: { question: { id: string } };
  }>(
    `/api/v1/question-banks/${bankId}/questions`,
    {
      question_type: "MCQ",
      topic_tag: "Hukum Newton",
      difficulty_label: "MEDIUM",
      weight: 1,
      stem_html: "<p>Satuan SI untuk gaya adalah?</p>",
      options_json: {
        type: "MCQ",
        options: [
          { key: "A", label_html: "<p>Joule</p>" },
          { key: "B", label_html: "<p>Watt</p>" },
          { key: "C", label_html: "<p>Newton</p>" },
          { key: "D", label_html: "<p>Pascal</p>" },
        ],
      },
      answer_key_json: { type: "MCQ", correct_key: "C" },
    },
    staffCookie
  );
  if (q2Res.status !== 201) {
    throw new Error(`Failed to create Q2: status=${q2Res.status}`);
  }

  return {
    tenantId,
    adminEmail,
    adminPassword,
    classroomId,
    bankId,
    q1Id: q1Res.json.data.question.id,
    q2Id: q2Res.json.data.question.id,
  };
}

async function launchGameSessionFromLobby(
  staffPage: Page,
  params: {
    launchButtonLabel: RegExp;
    bankId: string;
    playMode?: "LIVE" | "HOMEWORK" | "SPLIT_SCREEN";
    title: string;
  }
): Promise<{ sessionId: string; roomCode: string }> {
  await staffPage.getByRole("button", { name: params.launchButtonLabel }).click();
  await expect(staffPage.getByRole("dialog")).toBeVisible();

  // Wait for banksQuery to populate and auto-select the bank before changing other fields
  await expect(staffPage.locator("#game-bank-id")).toHaveValue(params.bankId);

  if (params.playMode) {
    await staffPage.locator("#game-play-mode").selectOption(params.playMode);
  }
  await staffPage.locator("#game-title").fill(params.title);

  await staffPage.getByRole("button", { name: "Buat & Buka Arena" }).click();
  await staffPage.waitForURL("**/permainan/*");

  const currentUrl = new URL(staffPage.url());
  const sessionId = currentUrl.pathname.split("/").pop() ?? "";
  expect(sessionId).not.toBe("");

  const roomCodeLocator = staffPage.getByTestId("projector-room-code");
  await expect(roomCodeLocator).toBeVisible();
  const roomCode = (await roomCodeLocator.innerText()).trim();
  expect(roomCode.length).toBeGreaterThanOrEqual(4);

  return { sessionId, roomCode };
}

async function joinStudentAtMain(
  studentPage: Page,
  roomCode: string,
  displayName: string
): Promise<void> {
  await studentPage.goto(`/main?code=${encodeURIComponent(roomCode)}`);
  await expect(studentPage.locator("#student-room-code")).toHaveValue(roomCode);
  const nameInput = studentPage.locator("#student-display-name");
  await expect(nameInput).toBeVisible();
  await nameInput.fill(displayName);
  await studentPage.getByRole("button", { name: "Gabung Permainan" }).click();
  await expect(studentPage.getByTestId("student-lobby-waiting")).toBeVisible();
}

test.describe("TEST-008 E2E: 3 Official Classroom Game Modes (/permainan & /main), Settings Tabs & Legal Pages", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  let fixtures: ProvisionedGameFixtures;

  test.beforeAll(async () => {
    ensureIsolatedE2eEnv(BASE_URL);
    await ensureE2eDatabaseReady();

    const runSuffix = crypto.randomUUID().slice(0, 8);
    fixtures = await provisionGameFixtures(runSuffix);
    createdTenantIds.push(fixtures.tenantId);
    createdUserEmails.push(fixtures.adminEmail);
  });

  test.afterAll(async () => {
    const remaining = await cleanupGameE2eFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    expect(remaining.remainingTenants).toBe(0);
    expect(remaining.remainingUsers).toBe(0);
    expect(remaining.remainingGameSessions).toBe(0);
    expect(remaining.remainingPaymentTransactions).toBe(0);
  });

  test("executes KUIS_SERENTAK, TARIK_TAMBANG_TIM (Live + Split-Screen), TANTANGAN_KELAS (Boss HP scaling), plus Settings & Legal smoke checks", async ({
    browser,
  }) => {
    const staffContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const student1Context: BrowserContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    const student2Context: BrowserContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });

    try {
      const staffPage = await staffContext.newPage();
      const student1Page = await student1Context.newPage();
      const student2Page = await student2Context.newPage();

      // Sign in as SCHOOL_ADMIN in desktop staff context
      await staffPage.goto("/masuk");
      await staffPage.locator("#signin-email").fill(fixtures.adminEmail);
      await staffPage.locator("#signin-password").fill(fixtures.adminPassword);
      await staffPage.getByRole("button", { name: /Masuk ke Ruang Kerja/i }).click();
      await staffPage.waitForURL("**/beranda");

      // Navigate to /permainan and verify strictly 3 official modes (no "Jelajah Ilmu")
      await staffPage.goto("/permainan");
      await expect(
        staffPage.getByRole("heading", { name: "Permainan Kelas Interaktif" })
      ).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Kuis Serentak" })).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Tarik Tambang Tim" })).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Tantangan Kelas" })).toBeVisible();
      await expect(staffPage.locator("body")).not.toContainText(/Jelajah Ilmu/i);

      // =========================================================================
      // (a) KUIS_SERENTAK: Projector -> Mobile Join -> >=56px MCQ -> Post-Game Summary
      // =========================================================================
      const quizSession = await launchGameSessionFromLobby(staffPage, {
        launchButtonLabel: /Luncurkan Kuis Serentak/i,
        bankId: fixtures.bankId,
        playMode: "LIVE",
        title: "E2E Kuis Serentak IPA",
      });

      await joinStudentAtMain(student1Page, quizSession.roomCode, "Kuis Siswa 1");

      // Teacher starts live session
      await staffPage.getByRole("button", { name: "Mulai Permainan Sekarang" }).click();
      await expect(staffPage.getByText("Soal 1 / 2")).toBeVisible();

      // Verify student receives Q1 and option buttons have >=56px touch targets
      const optionA = student1Page.getByTestId("game-option-A");
      await expect(optionA).toBeVisible();
      const optionABox = await optionA.boundingBox();
      expect(optionABox).not.toBeNull();
      expect(optionABox!.height).toBeGreaterThanOrEqual(56);

      // Answer Q1 WRONGLY (A instead of B) so "Topik Paling Banyak Salah" captures Fotosintesis
      await optionA.click();
      await expect(student1Page.getByTestId("answer-feedback-banner")).toContainText(
        "Jawaban Kurang Tepat"
      );

      // Teacher advances to Q2
      await staffPage.getByRole("button", { name: "Soal Berikutnya" }).click();
      await expect(staffPage.getByText("Soal 2 / 2")).toBeVisible();

      // Student waits for Q2 ("Soal 2 dari 2") and answers CORRECTLY (C)
      await expect(student1Page.getByText(/Soal 2 dari 2/)).toBeVisible();
      await student1Page.getByTestId("game-option-C").click();
      await expect(student1Page.getByTestId("answer-feedback-banner")).toContainText(
        "Jawaban Benar!"
      );
      await expect(student1Page.getByTestId("student-score-pill")).not.toHaveText("0 Poin");

      // Teacher finishes session -> verify "Topik Paling Banyak Salah" summary
      await staffPage.getByRole("button", { name: "Akhiri Sesi" }).click();
      await expect(staffPage.getByText("Topik Paling Banyak Salah")).toBeVisible();
      await expect(staffPage.getByText("Fotosintesis").first()).toBeVisible();
      await expect(staffPage.getByText("Papan Skor Akhir")).toBeVisible();
      await expect(staffPage.getByText("Kuis Siswa 1").first()).toBeVisible();

      // Student transitions to finished screen
      await expect(student1Page.getByTestId("student-game-finished")).toBeVisible();

      const quizPersisted = await readPersistedGameState(fixtures.tenantId, quizSession.sessionId);
      expect(quizPersisted.session?.status).toBe("FINISHED");
      expect(quizPersisted.responses).toHaveLength(2);

      // Return to /permainan
      await staffPage.getByRole("button", { name: "Kembali ke Daftar Permainan" }).click();
      await staffPage.waitForURL("**/permainan");

      // =========================================================================
      // (b) TARIK_TAMBANG_TIM: Live 2-Team Pull + Split-Screen Arena
      // =========================================================================
      const tugSession = await launchGameSessionFromLobby(staffPage, {
        launchButtonLabel: /Luncurkan Tarik Tambang Tim/i,
        bankId: fixtures.bankId,
        playMode: "LIVE",
        title: "E2E Tarik Tambang Live",
      });

      await joinStudentAtMain(student1Page, tugSession.roomCode, "Penarik Tim A");
      await joinStudentAtMain(student2Page, tugSession.roomCode, "Penarik Tim B");

      await staffPage.getByRole("button", { name: "Mulai Permainan Sekarang" }).click();
      await expect(staffPage.getByTestId("tug-of-war-arena")).toBeVisible();
      await expect(staffPage.getByTestId("tug-of-war-arena")).toContainText("Tim Biru (1");
      await expect(staffPage.getByTestId("tug-of-war-arena")).toContainText("Tim Zamrud (1");

      // Verify mobile TARIK TALI! button >=56px and pull mechanics
      const pullBtn1 = student1Page.getByTestId("pull-rope-button");
      await expect(pullBtn1).toBeVisible();
      const pullBtnBox = await pullBtn1.boundingBox();
      expect(pullBtnBox).not.toBeNull();
      expect(pullBtnBox!.height).toBeGreaterThanOrEqual(56);

      // Student 1 (Team A) selects B (correct) and clicks TARIK TALI!
      await student1Page.getByTestId("game-option-B").click();
      await pullBtn1.click();
      await expect(student1Page.getByTestId("answer-feedback-banner")).toContainText(
        "Jawaban Benar!"
      );
      // Rapid tap while button says "TARIK TALI! (Ketuk Cepat)"
      await pullBtn1.click();

      // Student 2 (Team B) selects A (wrong) and clicks TARIK TALI!
      await student2Page.getByTestId("game-option-A").click();
      await student2Page.getByTestId("pull-rope-button").click();
      await expect(student2Page.getByTestId("answer-feedback-banner")).toContainText(
        "Jawaban Kurang Tepat"
      );

      // Projector arena reflects Team A pull lead & strongest puller
      await expect(staffPage.getByTestId("tug-of-war-arena")).toContainText(
        "Penarik Terkuat: Penarik Tim A"
      );

      await staffPage.getByRole("button", { name: "Akhiri Sesi" }).click();
      await expect(staffPage.getByText("Pemenang: Tim Biru (Tim A)")).toBeVisible();

      // Also verify SPLIT_SCREEN mode on projector
      await staffPage.getByRole("button", { name: "Kembali ke Daftar Permainan" }).click();
      await staffPage.waitForURL("**/permainan");

      await launchGameSessionFromLobby(staffPage, {
        launchButtonLabel: /Luncurkan Tarik Tambang Tim/i,
        bankId: fixtures.bankId,
        playMode: "SPLIT_SCREEN",
        title: "E2E Tarik Tambang Split",
      });
      await staffPage.getByRole("button", { name: "Mulai Permainan Sekarang" }).click();
      const splitTeamA = staffPage.getByTestId("split-screen-team-A");
      const splitTeamB = staffPage.getByTestId("split-screen-team-B");
      await expect(splitTeamA).toBeVisible();
      await expect(splitTeamB).toBeVisible();

      await splitTeamA.getByRole("button", { name: /Oksigen/i }).click();
      await expect(splitTeamA).toContainText(/Benar \(\+/);
      await staffPage.getByRole("button", { name: "Akhiri Sesi" }).click();
      await expect(staffPage.getByText("Pemenang: Tim Biru (Tim A)")).toBeVisible();

      await staffPage.getByRole("button", { name: "Kembali ke Daftar Permainan" }).click();
      await staffPage.waitForURL("**/permainan");

      // =========================================================================
      // (c) TANTANGAN_KELAS: Co-op Boss HP Scales with Participant Count & Drops
      // =========================================================================
      await launchGameSessionFromLobby(staffPage, {
        launchButtonLabel: /Luncurkan Tantangan Kelas/i,
        bankId: fixtures.bankId,
        playMode: "LIVE",
        title: "E2E Tantangan Bos IPA",
      });

      // Initial scaled HP (1 * 2 * 70 = 140 HP)
      await expect(staffPage.getByText("HP Terskala: 140 HP")).toBeVisible();

      const roomCodeCoop = (await staffPage.getByTestId("projector-room-code").innerText()).trim();
      await joinStudentAtMain(student1Page, roomCodeCoop, "Pahlawan 1");
      await joinStudentAtMain(student2Page, roomCodeCoop, "Pahlawan 2");

      // Scaled to 2 participants (2 * 2 * 70 = 280 HP)
      await expect(staffPage.getByText("HP Terskala: 280 HP")).toBeVisible();

      await staffPage.getByRole("button", { name: "Mulai Permainan Sekarang" }).click();
      await expect(staffPage.getByTestId("coop-boss-arena")).toBeVisible();
      const bossHpLabel = staffPage.getByTestId("boss-hp-label");
      await expect(bossHpLabel).toHaveText("280 / 280 HP");

      // Student 1 answers Q1 correctly (B) -> deals >= 100 damage -> Boss HP drops below 280
      await expect(student1Page.getByTestId("game-option-B")).toBeVisible();
      await student1Page.getByTestId("game-option-B").click();
      await expect(student1Page.getByTestId("answer-feedback-banner")).toContainText(
        "Serangan Berhasil"
      );

      await expect(bossHpLabel).not.toHaveText("280 / 280 HP");
      const updatedHpText = await bossHpLabel.innerText();
      const hpMatch = updatedHpText.match(/^(\d+)\s*\/\s*280 HP$/);
      expect(hpMatch).not.toBeNull();
      expect(Number(hpMatch![1])).toBeLessThan(280);

      await staffPage.getByRole("button", { name: "Akhiri Sesi" }).click();
      await expect(staffPage.getByText("Topik Paling Banyak Salah")).toBeVisible();

      // =========================================================================
      // (d) Smoke Checks: /pengaturan?tab=langganan, ?tab=privasi, Legal Pages
      // =========================================================================
      await staffPage.goto("/pengaturan?tab=langganan");
      await expect(
        staffPage.getByRole("heading", { name: "Langganan & Kuota AI Sekolah" })
      ).toBeVisible();
      await expect(
        staffPage.getByRole("button", { name: /\+100 Unit AI \(Rp25\.000\)/ })
      ).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Hemat" })).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Standar" })).toBeVisible();
      await expect(staffPage.getByRole("heading", { name: "Sekolah Besar" })).toBeVisible();

      await staffPage.goto("/pengaturan?tab=privasi");
      await expect(
        staffPage.getByRole("heading", { name: /Privasi & Keamanan Data Sekolah \(UU PDP\)/i })
      ).toBeVisible();
      await expect(staffPage.getByText("Unduh School DPA (PDF)")).toBeVisible();
      await expect(
        staffPage.getByRole("button", { name: /Unduh Arsip Data \(JSON\)/ })
      ).toBeVisible();
      await expect(
        staffPage.getByRole("button", { name: /Ajukan Penghapusan Sekolah/ })
      ).toBeVisible();

      await staffPage.goto("/syarat-ketentuan");
      await expect(
        staffPage.getByRole("heading", { name: /Syarat & Ketentuan/i }).first()
      ).toBeVisible();
      await expect(staffPage.locator("body")).not.toContainText(/PAUD/i);

      await staffPage.goto("/kebijakan-privasi");
      await expect(
        staffPage.getByRole("heading", { name: /Kebijakan Privasi/i }).first()
      ).toBeVisible();
      await expect(staffPage.locator("body")).toContainText(/UU PDP/i);
      await expect(staffPage.locator("body")).not.toContainText(/PAUD/i);
    } finally {
      await student2Context.close();
      await student1Context.close();
      await staffContext.close();
    }
  });
});
