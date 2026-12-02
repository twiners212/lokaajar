import { inArray, sql } from "drizzle-orm";
import { closeDbClients, createMigrationDb, withTenantContext } from "../../../src/db";
import {
  attendanceSessions,
  authUsers,
  curriculumDocuments,
  examSessions,
  gameSessions,
  gradebookColumns,
  paymentTransactions,
  students,
  tenants,
} from "../../../src/db/schema";
import { generateUuidV7 } from "../../../src/lib/uuid";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";

export interface ProvisionedWcagFixtures {
  tenantId: string;
  adminEmail: string;
  adminPassword: string;
  classroomId: string;
  subjectId: string;
  curriculumDocId: string;
  bankId: string;
  openExamSessionId: string;
  openExamSessionCode: string;
  openExamPin: string;
  openExamToken: string;
  closedExamSessionId: string;
  gameSessionId: string;
  gameRoomCode: string;
  student1Id: string;
  student1Name: string;
  student2Id: string;
  student2Name: string;
}

function extractCookieHeader(setCookies: string[]): string {
  return setCookies
    .map((header) => header.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.includes("="))
    .join("; ");
}

async function apiRequestJson<T>(
  method: "POST" | "PATCH" | "GET",
  path: string,
  body?: unknown,
  cookie?: string,
  forwardedIp?: string
): Promise<{ status: number; json: T; setCookies: string[] }> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...(forwardedIp ? { "x-forwarded-for": forwardedIp } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await response.json()) as T;
  const setCookies = response.headers.getSetCookie();
  return { status: response.status, json, setCookies };
}

export async function provisionWcagFixtures(runSuffix: string): Promise<ProvisionedWcagFixtures> {
  const adminEmail = `e2e-wcag-${runSuffix}@test.lokaajar.id`;
  const adminPassword = "StrongPassword!2026";
  const openExamPin = "7391";
  const seedIpBase = `10.77.${(Number.parseInt(runSuffix.slice(0, 2), 16) || 1) % 250}`;

  const reg = await apiRequestJson<{
    ok: boolean;
    data: {
      tenant: { id: string };
      user: { id: string };
      academic_year: { id: string };
    };
  }>(
    "POST",
    "/api/v1/tenants/register",
    {
      institution_name: `SMP WCAG Audit ${runSuffix}`,
      institution_type: "SEKOLAH",
      levels: ["SMP"],
      admin_name: "Admin Guru WCAG",
      admin_email: adminEmail,
      password: adminPassword,
      initial_roles: ["TEACHER", "PROCTOR"],
    },
    undefined,
    `${seedIpBase}.1`
  );
  if (reg.status !== 201 || !reg.json.ok) {
    throw new Error(`WCAG seed: failed to register tenant (status=${reg.status})`);
  }

  const tenantId = reg.json.data.tenant.id;
  const adminUserId = reg.json.data.user.id;
  const academicYearId = reg.json.data.academic_year.id;
  const staffCookie = extractCookieHeader(reg.setCookies);

  try {
    const clsRes = await apiRequestJson<{ ok: boolean; data: { classroom: { id: string } } }>(
      "POST",
      "/api/v1/classrooms",
      {
        academic_year_id: academicYearId,
        name: "VIII WCAG",
        grade_level: "8",
        phase: "D",
      },
      staffCookie
    );
    if (clsRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create classroom (status=${clsRes.status})`);
    }
    const classroomId = clsRes.json.data.classroom.id;

    const subRes = await apiRequestJson<{ ok: boolean; data: { subject: { id: string } } }>(
      "POST",
      "/api/v1/subjects",
      {
        code: "IPA8",
        name: "Ilmu Pengetahuan Alam",
        default_kktp: 75,
      },
      staffCookie
    );
    if (subRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create subject (status=${subRes.status})`);
    }
    const subjectId = subRes.json.data.subject.id;

    const student1Id = generateUuidV7();
    const student2Id = generateUuidV7();
    const student1Name = `Nadia WCAG ${runSuffix}`;
    const student2Name = `Bima WCAG ${runSuffix}`;

    await withTenantContext(tenantId, async (tx) => {
      await tx.insert(students).values([
        {
          id: student1Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: student1Name,
          student_number: `NIS-W1-${runSuffix}`,
          gender: "P",
          is_active: true,
        },
        {
          id: student2Id,
          tenant_id: tenantId,
          classroom_id: classroomId,
          full_name: student2Name,
          student_number: `NIS-W2-${runSuffix}`,
          gender: "L",
          is_active: true,
        },
      ]);
    });

    const evRes = await apiRequestJson<{ ok: boolean; data: { exam_event: { id: string } } }>(
      "POST",
      "/api/v1/exam-events",
      {
        title: `PTS Genap WCAG ${runSuffix}`,
        start_date: "2026-12-01",
        end_date: "2026-12-20",
        status: "ACTIVE",
      },
      staffCookie
    );
    if (evRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create exam event (status=${evRes.status})`);
    }
    const examEventId = evRes.json.data.exam_event.id;

    // Switch to TEACHER to seed curriculum document, question bank, exams, gradebook, attendance, and game
    const toTeacher = await apiRequestJson<{ ok: boolean }>(
      "POST",
      "/api/v1/auth/switch-role",
      { role: "TEACHER" },
      staffCookie
    );
    if (toTeacher.status !== 200) {
      throw new Error(`WCAG seed: failed to switch to TEACHER (status=${toTeacher.status})`);
    }

    const docRes = await apiRequestJson<{
      ok: boolean;
      data: { document: { id: string } };
    }>(
      "POST",
      "/api/v1/curriculum/documents",
      {
        academic_year_id: academicYearId,
        subject_id: subjectId,
        doc_type: "RPM",
        title: `RPM Fotosintesis WCAG ${runSuffix}`,
        grade_phase: "D",
        effective_weeks: 4,
        jp_per_week: 5,
        pedagogy_model: "Pembelajaran Mendalam (Deep Learning)",
        graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI"],
        facility_context: "Proyektor Kelas; Buku Paket",
        visibility: "SHARED_LIBRARY",
        reviewed_by_teacher: true,
        content_json: {
          topic: "Fotosintesis dan Energi",
          grade_level: "Kelas 8",
          cp_summary: "Peserta didik memahami proses fotosintesis pada tumbuhan hijau.",
          learning_objectives: ["Menjelaskan peran klorofil dalam fotosintesis."],
          rpm_modul_ajar: {
            identifikasi: "<p>Identifikasi kesiapan belajar siswa kelas VIII.</p>",
            desain_pembelajaran: "<p>Diskusi kelompok berbasis pengamatan daun.</p>",
            pengalaman_belajar: {
              memahami: "<p>Mengamati reaksi terang dan gelap.</p>",
              mengaplikasi: "<p>Melakukan uji Sachs sederhana.</p>",
              merefleksi: "<p>Menulis kesimpulan pengamatan.</p>",
            },
            asesmen: "<p>Kuis formatif 4 butir dan rubrik laporan.</p>",
          },
          lkpd: {
            judul: "LKPD Uji Fotosintesis",
            petunjuk_belajar: "<p>Kerjakan secara berpasangan.</p>",
            aktivitas: [
              {
                nomor: 1,
                judul: "Pengamatan Daun",
                instruksi: "<p>Bandingkan daun terkena cahaya dan tertutup.</p>",
                hasil_yang_diharapkan: "Menemukan perbedaan kandungan amilum.",
              },
            ],
          },
          rubrik: {
            skala_penilaian: "Skala 1-4 (Berkembang - Mahir)",
            kriteria: [
              {
                aspek: "Analisis Data",
                indikator_mahir: "Mengaitkan hasil uji dengan teori secara lengkap.",
                indikator_cakap: "Menjelaskan hasil uji dengan tepat.",
                indikator_berkembang: "Memerlukan bimbingan membaca hasil.",
                bobot_persen: 100,
              },
            ],
          },
          instrumen: {
            ringkasan: "<p>Instrumen soal formatif IPA.</p>",
            daftar_pertanyaan: [
              {
                nomor: 1,
                jenis: "FORMATIF",
                pertanyaan: "<p>Apa gas yang dihasilkan fotosintesis?</p>",
                kunci_atau_panduan: "<p>Oksigen (O2).</p>",
              },
            ],
          },
          refleksi: {
            refleksi_guru: ["Waktu praktikum mencukupi."],
            refleksi_peserta_didik: ["Bagian mana yang paling menarik?"],
            rencana_tindak_lanjut: "<p>Pengayaan materi respirasi sel.</p>",
          },
        },
      },
      staffCookie
    );
    if (docRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create curriculum doc (status=${docRes.status})`);
    }
    const curriculumDocId = docRes.json.data.document.id;

    const bankRes = await apiRequestJson<{
      ok: boolean;
      data: { question_bank: { id: string } };
    }>(
      "POST",
      "/api/v1/question-banks",
      {
        subject_id: subjectId,
        title: `Bank Soal WCAG ${runSuffix}`,
        grade_phase: "D",
      },
      staffCookie
    );
    if (bankRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create question bank (status=${bankRes.status})`);
    }
    const bankId = bankRes.json.data.question_bank.id;

    const qPayloads = [
      {
        question_type: "MCQ",
        topic_tag: "Fotosintesis",
        difficulty_label: "EASY",
        weight: 2,
        stem_html: "<p>Gas utama yang dilepaskan saat fotosintesis adalah?</p>",
        options_json: {
          type: "MCQ",
          options: [
            { key: "A", label_html: "<p>Nitrogen</p>" },
            { key: "B", label_html: "<p>Oksigen</p>" },
            { key: "C", label_html: "<p>Metana</p>" },
            { key: "D", label_html: "<p>Argon</p>" },
          ],
        },
        answer_key_json: { type: "MCQ", correct_key: "B" },
      },
      {
        question_type: "MCQ",
        topic_tag: "Sistem Gerak",
        difficulty_label: "MEDIUM",
        weight: 2,
        stem_html: "<p>Sendi yang memungkinkan gerakan ke satu arah adalah?</p>",
        options_json: {
          type: "MCQ",
          options: [
            { key: "A", label_html: "<p>Peluru</p>" },
            { key: "B", label_html: "<p>Putar</p>" },
            { key: "C", label_html: "<p>Engsel</p>" },
            { key: "D", label_html: "<p>Geser</p>" },
          ],
        },
        answer_key_json: { type: "MCQ", correct_key: "C" },
      },
    ];

    for (const qPayload of qPayloads) {
      const qRes = await apiRequestJson<{ ok: boolean }>(
        "POST",
        `/api/v1/question-banks/${bankId}/questions`,
        qPayload,
        staffCookie
      );
      if (qRes.status !== 201) {
        throw new Error(`WCAG seed: failed to create question (status=${qRes.status})`);
      }
    }

    // 1) OPEN exam session (for SCR-08, SCR-12, SCR-13A, SCR-13B)
    const openSessRes = await apiRequestJson<{
      ok: boolean;
      data: { exam_session: { id: string } };
    }>(
      "POST",
      "/api/v1/exam-sessions",
      {
        exam_event_id: examEventId,
        classroom_id: classroomId,
        subject_id: subjectId,
        question_bank_id: bankId,
        proctor_id: adminUserId,
        title: `Ujian Aktif WCAG ${runSuffix}`,
        room_label: "Ruang WCAG 01",
        pin: openExamPin,
        duration_minutes: 45,
        grace_window_sec: 45,
        strict_mode: true,
        max_strikes: 3,
        shuffle_questions: false,
        shuffle_options: false,
        show_score_to_student: true,
        kktp_threshold: 75,
      },
      staffCookie
    );
    if (openSessRes.status !== 201) {
      throw new Error(
        `WCAG seed: failed to create open exam session (status=${openSessRes.status})`
      );
    }
    const openExamSessionId = openSessRes.json.data.exam_session.id;

    const openPubRes = await apiRequestJson<{
      ok: boolean;
      data: { exam_session: { session_code: string; active_token: string } };
    }>("POST", `/api/v1/exam-sessions/${openExamSessionId}/publish`, {}, staffCookie);
    if (openPubRes.status !== 200) {
      throw new Error(
        `WCAG seed: failed to publish open exam session (status=${openPubRes.status})`
      );
    }

    // 2) CLOSED exam session with submitted student results & CTT analysis (for SCR-09)
    const closedPin = "6420";
    const closedSessRes = await apiRequestJson<{
      ok: boolean;
      data: { exam_session: { id: string } };
    }>(
      "POST",
      "/api/v1/exam-sessions",
      {
        exam_event_id: examEventId,
        classroom_id: classroomId,
        subject_id: subjectId,
        question_bank_id: bankId,
        proctor_id: adminUserId,
        title: `Ujian Selesai CTT ${runSuffix}`,
        room_label: "Ruang WCAG 02",
        pin: closedPin,
        duration_minutes: 30,
        grace_window_sec: 30,
        strict_mode: false,
        max_strikes: 3,
        shuffle_questions: false,
        shuffle_options: false,
        show_score_to_student: true,
        kktp_threshold: 75,
      },
      staffCookie
    );
    if (closedSessRes.status !== 201) {
      throw new Error(
        `WCAG seed: failed to create closed exam session (status=${closedSessRes.status})`
      );
    }
    const closedExamSessionId = closedSessRes.json.data.exam_session.id;

    const closedPubRes = await apiRequestJson<{
      ok: boolean;
      data: { exam_session: { session_code: string; active_token: string } };
    }>("POST", `/api/v1/exam-sessions/${closedExamSessionId}/publish`, {}, staffCookie);
    if (closedPubRes.status !== 200) {
      throw new Error(
        `WCAG seed: failed to publish closed exam session (status=${closedPubRes.status})`
      );
    }
    const closedCode = closedPubRes.json.data.exam_session.session_code;
    const closedToken = closedPubRes.json.data.exam_session.active_token;

    for (const [idx, studentId] of [student1Id, student2Id].entries()) {
      const joinRes = await apiRequestJson<{
        ok: boolean;
        data: {
          questions: Array<{ session_question_id: string }>;
        };
      }>(
        "POST",
        "/api/v1/student/exam/join",
        {
          session_code: closedCode,
          pin: closedPin,
          active_token: closedToken,
          student_id: studentId,
        },
        undefined,
        `${seedIpBase}.${10 + idx}`
      );
      if (joinRes.status !== 200) {
        throw new Error(`WCAG seed: failed student join for CTT (status=${joinRes.status})`);
      }
      const studentCookie = extractCookieHeader(joinRes.setCookies);
      const qs = joinRes.json.data.questions;

      const submitRes = await apiRequestJson<{ ok: boolean }>(
        "POST",
        "/api/v1/student/exam/submit",
        {
          client_sent_at: new Date().toISOString(),
          answers: [
            {
              session_question_id: qs[0]!.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: idx === 0 ? "B" : "A" },
              is_flagged_unsure: false,
            },
            {
              session_question_id: qs[1]!.session_question_id,
              client_seq: 1,
              answer_payload: { selected_key: idx === 0 ? "C" : "D" },
              is_flagged_unsure: false,
            },
          ],
          proctor_events: [],
        },
        studentCookie,
        `${seedIpBase}.${20 + idx}`
      );
      if (submitRes.status !== 200) {
        throw new Error(`WCAG seed: failed student submit for CTT (status=${submitRes.status})`);
      }
    }

    const closeRes = await apiRequestJson<{ ok: boolean }>(
      "PATCH",
      `/api/v1/exam-sessions/${closedExamSessionId}`,
      { status: "CLOSED" },
      staffCookie
    );
    if (closeRes.status !== 200) {
      throw new Error(`WCAG seed: failed to close exam session (status=${closeRes.status})`);
    }

    const analysisRes = await apiRequestJson<{ ok: boolean }>(
      "POST",
      `/api/v1/exam-sessions/${closedExamSessionId}/analysis`,
      {},
      staffCookie
    );
    if (analysisRes.status !== 200) {
      throw new Error(`WCAG seed: failed to compute CTT analysis (status=${analysisRes.status})`);
    }

    // 3) Gradebook column + Attendance session (for SCR-10)
    const colRes = await apiRequestJson<{ ok: boolean }>(
      "POST",
      "/api/v1/gradebook/columns",
      {
        classroom_id: classroomId,
        subject_id: subjectId,
        academic_year_id: academicYearId,
        semester: 1,
        category: "SUMATIF",
        title: `Sumatif IPA ${runSuffix}`,
        weight: 1,
      },
      staffCookie
    );
    if (colRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create gradebook column (status=${colRes.status})`);
    }

    const attRes = await apiRequestJson<{ ok: boolean }>(
      "POST",
      "/api/v1/attendance/sessions",
      {
        classroom_id: classroomId,
        subject_id: subjectId,
        session_date: "2026-12-01",
        topic_note: "Pertemuan Ekosistem",
        records: [
          { student_id: student1Id, status: "HADIR" },
          { student_id: student2Id, status: "IZIN", note: "Lomba sains" },
        ],
      },
      staffCookie
    );
    if (attRes.status !== 201 && attRes.status !== 200) {
      throw new Error(`WCAG seed: failed to create attendance session (status=${attRes.status})`);
    }

    // 4) Classroom Game session (KUIS_SERENTAK LIVE + START so SCR-11 & SCR-13C have active questions)
    const gameCreateRes = await apiRequestJson<{
      ok: boolean;
      data: { game_session: { id: string; room_code: string } };
    }>(
      "POST",
      "/api/v1/games/sessions",
      {
        bank_id: bankId,
        classroom_id: classroomId,
        title: `Kuis WCAG ${runSuffix}`,
        game_mode: "KUIS_SERENTAK",
        play_mode: "LIVE",
        time_per_question_sec: 60,
        max_participants: 30,
        allow_nickname: true,
      },
      staffCookie
    );
    if (gameCreateRes.status !== 201) {
      throw new Error(`WCAG seed: failed to create game session (status=${gameCreateRes.status})`);
    }
    const gameSessionId = gameCreateRes.json.data.game_session.id;
    const gameRoomCode = gameCreateRes.json.data.game_session.room_code;

    const gameStartRes = await apiRequestJson<{ ok: boolean }>(
      "POST",
      `/api/v1/games/sessions/${gameSessionId}/control`,
      { action: "START" },
      staffCookie
    );
    if (gameStartRes.status !== 200) {
      throw new Error(`WCAG seed: failed to start game session (status=${gameStartRes.status})`);
    }

    // Return active role to SCHOOL_ADMIN so browser login starts with full access to Settings
    await apiRequestJson<{ ok: boolean }>(
      "POST",
      "/api/v1/auth/switch-role",
      { role: "SCHOOL_ADMIN" },
      staffCookie
    );

    return {
      tenantId,
      adminEmail,
      adminPassword,
      classroomId,
      subjectId,
      curriculumDocId,
      bankId,
      openExamSessionId,
      openExamSessionCode: openPubRes.json.data.exam_session.session_code,
      openExamPin,
      openExamToken: openPubRes.json.data.exam_session.active_token,
      closedExamSessionId,
      gameSessionId,
      gameRoomCode,
      student1Id,
      student1Name,
      student2Id,
      student2Name,
    };
  } catch (error) {
    await cleanupWcagFixtures({ tenantIds: [tenantId], userEmails: [adminEmail] }).catch(
      () => undefined
    );
    throw error;
  }
}

export async function cleanupWcagFixtures(params: {
  tenantIds: string[];
  userEmails: string[];
}): Promise<{
  remainingTenants: number;
  remainingUsers: number;
  remainingExamSessions: number;
  remainingGameSessions: number;
  remainingPaymentTransactions: number;
  remainingCurriculumDocs: number;
  remainingGradebookCols: number;
  remainingAttendanceSessions: number;
}> {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    throw new Error("DATABASE_MIGRATION_URL is required for WCAG E2E cleanup.");
  }

  const handle = createMigrationDb(migrationUrl);
  try {
    if (params.tenantIds.length > 0) {
      await handle.db.delete(tenants).where(inArray(tenants.id, params.tenantIds));
    }
    if (params.userEmails.length > 0) {
      await handle.db.delete(authUsers).where(inArray(authUsers.email, params.userEmails));
    }

    const hasTenants = params.tenantIds.length > 0;

    const [tenantCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(tenants)
          .where(inArray(tenants.id, params.tenantIds))
      : [{ count: 0 }];

    const [userCount] =
      params.userEmails.length > 0
        ? await handle.db
            .select({ count: sql<number>`count(*)::int` })
            .from(authUsers)
            .where(inArray(authUsers.email, params.userEmails))
        : [{ count: 0 }];

    const [examCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(examSessions)
          .where(inArray(examSessions.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    const [gameCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(gameSessions)
          .where(inArray(gameSessions.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    const [paymentCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(paymentTransactions)
          .where(inArray(paymentTransactions.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    const [docCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(curriculumDocuments)
          .where(inArray(curriculumDocuments.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    const [colCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(gradebookColumns)
          .where(inArray(gradebookColumns.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    const [attCount] = hasTenants
      ? await handle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(attendanceSessions)
          .where(inArray(attendanceSessions.tenant_id, params.tenantIds))
      : [{ count: 0 }];

    return {
      remainingTenants: tenantCount?.count ?? 0,
      remainingUsers: userCount?.count ?? 0,
      remainingExamSessions: examCount?.count ?? 0,
      remainingGameSessions: gameCount?.count ?? 0,
      remainingPaymentTransactions: paymentCount?.count ?? 0,
      remainingCurriculumDocs: docCount?.count ?? 0,
      remainingGradebookCols: colCount?.count ?? 0,
      remainingAttendanceSessions: attCount?.count ?? 0,
    };
  } finally {
    await handle.close();
    await closeDbClients();
  }
}
