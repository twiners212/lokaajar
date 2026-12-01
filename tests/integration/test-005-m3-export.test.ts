import "./helpers/test-env";
import mammoth from "mammoth";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import { POST as documentsPost } from "@/app/api/v1/curriculum/documents/route";
import { PATCH as documentPatch } from "@/app/api/v1/curriculum/documents/[id]/route";
import { GET as documentExportGet } from "@/app/api/v1/curriculum/documents/[id]/export/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as letterheadLogoPost } from "@/app/api/v1/tenant/letterhead-logo/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { PATCH as tenantSettingsPatch } from "@/app/api/v1/tenant/settings/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients } from "@/db";
import { getDbSchemaName } from "@/db/schema/schema-base";
import type { CurriculumContentJson } from "@/db/schema/types";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { resetStorageClientForTests, setStorageBucketAdapterForTests } from "@/lib/storage";
import {
  resetDocumentLogoLoaderForTests,
  setDocumentLogoLoaderForTests,
} from "@/modules/document-export";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

const VALID_1X1_PNG_BYTES = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  )
);

function buildExportableContent(): CurriculumContentJson {
  return {
    topic: "Hukum Newton",
    grade_level: "VIII",
    cp_summary: "<p>Peserta didik memahami konsep gaya dan gerak.</p><script>alert(1)</script>",
    learning_objectives: ["Menjelaskan Hukum I, II, dan III Newton dalam keseharian."],
    rpm_modul_ajar: {
      identifikasi: "<p>Peserta didik kelas VIII memahami dasar besaran fisika.</p>",
      desain_pembelajaran: "<p>Pembelajaran berbasis inkuiri dengan alat peraga sederhana.</p>",
      pengalaman_belajar: {
        memahami: "<p>Mengamati demonstrasi koin di atas kertas.</p>",
        mengaplikasi: "<p>Menghitung percepatan benda pada LKPD kelompok.</p>",
        merefleksi: "<p>Menyimpulkan kaitan massa, gaya, dan percepatan.</p>",
      },
      asesmen: "<p>Asesmen formatif berbasis rubrik kerja dan kuis singkat.</p>",
    },
    lkpd: {
      judul: "LKPD Eksplorasi Gaya dan Gerak",
      petunjuk_belajar: "<p>Lakukan percobaan bersama kelompok dengan tertib.</p>",
      aktivitas: [
        {
          nomor: 1,
          judul: "Uji Kelembaman Benda",
          instruksi: "<p>Tarik kertas di bawah koin secara perlahan lalu cepat.</p>",
          hasil_yang_diharapkan: "Peserta didik mengamati kecenderungan benda diam.",
        },
      ],
    },
    rubrik: {
      skala_penilaian: "Skala 1-4 (Berkembang - Mahir)",
      kriteria: [
        {
          aspek: "Analisis Konsep Gaya",
          indikator_mahir: "Menjelaskan 3 hukum Newton beserta contoh tepat.",
          indikator_cakap: "Menjelaskan 2 hukum Newton dengan tepat.",
          indikator_berkembang: "Memerlukan bimbingan mengaitkan contoh.",
          bobot_persen: 100,
        },
      ],
    },
    instrumen: {
      ringkasan: "<p>Instrumen evaluasi pemahaman Hukum Newton.</p>",
      daftar_pertanyaan: [
        {
          nomor: 1,
          jenis: "FORMATIF",
          pertanyaan: "<p>Sebuah benda 2 kg didorong gaya 10 N. Hitung percepatannya.</p>",
          kunci_atau_panduan: "<p>a = F / m = 5 m/s^2</p>",
        },
      ],
    },
    refleksi: {
      refleksi_guru: ["Apakah percobaan dapat diikuti seluruh siswa?"],
      refleksi_peserta_didik: ["Contoh Hukum Newton apa yang paling dekat dengan hidupmu?"],
      rencana_tindak_lanjut: "<p>Berikan latihan terstruktur bagi peserta didik remedial.</p>",
    },
    prota_promes: {
      semester: "1",
      entries: [
        {
          materi_pokok: "Gaya dan Gerak (Hukum Newton)",
          alokasi_minggu: 4,
          alokasi_jp: 16,
          bulan_atau_pekan: "Agustus",
          keterangan: "Termasuk praktikum sederhana",
        },
      ],
    },
  };
}

async function switchRole(cookieHeader: string, role: "SCHOOL_ADMIN" | "TEACHER" | "PROCTOR") {
  const res = await switchRolePost(
    createJsonRequest(
      "http://localhost:3000/api/v1/auth/switch-role",
      "POST",
      { role },
      { cookie: cookieHeader }
    )
  );
  expect(res.status).toBe(200);
}

describe("TEST-005 M3 Integration: GET /api/v1/curriculum/documents/:id/export (.docx & .pdf)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let teacherA1Cookie = "";
  let teacherA2Cookie = "";
  let subjectAId = "";
  let docAId = "";

  let tenantBId = "";
  let teacherB1Cookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    setStorageBucketAdapterForTests({
      async upload(path) {
        return { data: { path }, error: null };
      },
      async remove() {
        return { data: [], error: null };
      },
      async createSignedUrl(path) {
        return { data: { signedUrl: `https://mock-storage.local/${path}` }, error: null };
      },
    });

    const emailA1 = `m3-exp-a1-${runSuffix}@test.lokaajar.id`;
    const emailA2 = `m3-exp-a2-${runSuffix}@test.lokaajar.id`;
    const emailB1 = `m3-exp-b1-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA1, emailA2, emailB1);

    // Register Tenant A (SCHOOL_ADMIN + TEACHER)
    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Ekspor Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        npsn: "20107777",
        address: "Jl. Merdeka Belajar No. 7",
        admin_name: "Guru Ekspor Satu",
        admin_email: emailA1,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as { data: { tenant: { id: string } } };
    tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    teacherA1Cookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    // Set Principal name & NIP on Tenant A
    const patchSettingsRes = await tenantSettingsPatch(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/settings",
        "PATCH",
        {
          principal_name: "Drs. Hendra Wijaya",
          principal_nip: "196808171994031005",
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(patchSettingsRes.status).toBe(200);

    // Upload mocked school letterhead PNG
    const formData = new FormData();
    formData.append(
      "file",
      new File([VALID_1X1_PNG_BYTES], "kop-sekolah.png", { type: "image/png" })
    );
    const logoUploadRes = await letterheadLogoPost(
      new Request("http://localhost:3000/api/v1/tenant/letterhead-logo", {
        method: "POST",
        headers: { cookie: teacherA1Cookie },
        body: formData,
      })
    );
    expect(logoUploadRes.status).toBe(200);

    // Create Subject on Tenant A
    const subARes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "Ilmu Pengetahuan Alam", default_kktp: 75 },
        { cookie: teacherA1Cookie }
      )
    );
    expect(subARes.status).toBe(201);
    const subABody = (await subARes.json()) as { data: { subject: { id: string } } };
    subjectAId = subABody.data.subject.id;

    // Add Teacher A2 on Tenant A
    const addA2Res = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Ekspor Dua",
          email: emailA2,
          password: "TeacherTwo!2026",
          roles: ["TEACHER"],
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(addA2Res.status).toBe(201);

    const signInA2Res = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: emailA2,
        password: "TeacherTwo!2026",
      })
    );
    expect(signInA2Res.status).toBe(200);
    teacherA2Cookie = extractSessionCookieHeader(signInA2Res.headers.getSetCookie());

    // Switch Teacher A1 to TEACHER active role and create curriculum document
    await switchRole(teacherA1Cookie, "TEACHER");

    const createDocRes = await documentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "RPM",
          title: "RPM Hukum Newton Kelas VIII",
          grade_phase: "D",
          effective_weeks: 4,
          jp_per_week: 4,
          pedagogy_model: "Pembelajaran Mendalam (Inkuiri)",
          graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI"],
          facility_context: "Kelas tanpa proyektor",
          content_json: buildExportableContent(),
          visibility: "PRIVATE",
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(createDocRes.status).toBe(201);
    const createDocBody = (await createDocRes.json()) as {
      data: { document: { id: string } };
    };
    docAId = createDocBody.data.document.id;

    // Register Tenant B
    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP Ekspor Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Beta Ekspor",
        admin_email: emailB1,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    teacherB1Cookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
    await switchRole(teacherB1Cookie, "TEACHER");
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
    resetDocumentLogoLoaderForTests();
  });

  afterAll(async () => {
    resetDocumentLogoLoaderForTests();
    resetStorageClientForTests();
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("exports HTTP 200 valid .docx and .pdf with letterhead, signatures, and XSS neutralization", async () => {
    setDocumentLogoLoaderForTests(async () => VALID_1X1_PNG_BYTES);

    // 1. Export .docx
    const docxRes = await documentExportGet(
      new Request(
        `http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=docx`,
        {
          method: "GET",
          headers: { cookie: teacherA1Cookie },
        }
      ),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(docxRes.status).toBe(200);
    expect(docxRes.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    expect(docxRes.headers.get("content-disposition")).toMatch(
      /^attachment; filename="[a-z0-9-]+\.docx"$/
    );

    const docxBuffer = Buffer.from(await docxRes.arrayBuffer());
    expect(docxBuffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    const extracted = await mammoth.extractRawText({ buffer: docxBuffer });
    expect(extracted.value).toContain(`SMP EKSPOR ALPHA ${runSuffix.toUpperCase()}`);
    expect(extracted.value).toContain("RPM Hukum Newton Kelas VIII");
    expect(extracted.value).toContain("Drs. Hendra Wijaya");
    expect(extracted.value).toContain("Guru Ekspor Satu");
    expect(extracted.value).toContain("16 JP (4 pekan x 4 JP/pekan)");
    expect(extracted.value).not.toContain("<script>");
    expect(extracted.value).not.toContain("alert(1)");

    // 2. Export .pdf
    const pdfRes = await documentExportGet(
      new Request(`http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=pdf`, {
        method: "GET",
        headers: { cookie: teacherA1Cookie },
      }),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    expect(pdfRes.headers.get("content-disposition")).toMatch(
      /^attachment; filename="[a-z0-9-]+\.pdf"$/
    );

    const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuffer.byteLength).toBeGreaterThan(1000);
    expect(pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBuffer.subarray(-16).toString("ascii").trim()).toContain("%%EOF");
  });

  it("rejects unauthenticated requests (401), invalid export formats (400), and cross-tenant exports (404)", async () => {
    // Unauthenticated -> 401
    const unauthRes = await documentExportGet(
      new Request(`http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=pdf`, {
        method: "GET",
      }),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(unauthRes.status).toBe(401);

    // Invalid format -> 400
    const badFormatRes = await documentExportGet(
      new Request(
        `http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=xlsx`,
        {
          method: "GET",
          headers: { cookie: teacherA1Cookie },
        }
      ),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(badFormatRes.status).toBe(400);
    const badFormatBody = (await badFormatRes.json()) as { error: { code: string } };
    expect(badFormatBody.error.code).toBe("VALIDATION_ERROR");

    // Missing format -> 400
    const missingFormatRes = await documentExportGet(
      new Request(`http://localhost:3000/api/v1/curriculum/documents/${docAId}/export`, {
        method: "GET",
        headers: { cookie: teacherA1Cookie },
      }),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(missingFormatRes.status).toBe(400);

    // Private doc requested by another teacher in same tenant -> 403
    const privateOtherRes = await documentExportGet(
      new Request(
        `http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=docx`,
        {
          method: "GET",
          headers: { cookie: teacherA2Cookie },
        }
      ),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(privateOtherRes.status).toBe(403);

    // Publish to SHARED_LIBRARY -> peer teacher in Tenant A can export, Tenant B still gets 404
    const sharePatchRes = await documentPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${docAId}`,
        "PATCH",
        { visibility: "SHARED_LIBRARY" },
        { cookie: teacherA1Cookie }
      ),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(sharePatchRes.status).toBe(200);

    const peerSharedRes = await documentExportGet(
      new Request(`http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=pdf`, {
        method: "GET",
        headers: { cookie: teacherA2Cookie },
      }),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(peerSharedRes.status).toBe(200);

    // Cross-tenant export (Tenant B requesting Tenant A's SHARED_LIBRARY doc) -> 404
    const crossTenantDocxRes = await documentExportGet(
      new Request(
        `http://localhost:3000/api/v1/curriculum/documents/${docAId}/export?format=docx`,
        {
          method: "GET",
          headers: { cookie: teacherB1Cookie },
        }
      ),
      { params: Promise.resolve({ id: docAId }) }
    );
    expect(crossTenantDocxRes.status).toBe(404);
    const crossTenantBody = (await crossTenantDocxRes.json()) as { error: { code: string } };
    expect(crossTenantBody.error.code).toBe("NOT_FOUND");
  });
});
