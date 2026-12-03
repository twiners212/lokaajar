import "./helpers/test-env";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import {
  GET as documentsGet,
  POST as documentsPost,
} from "@/app/api/v1/curriculum/documents/route";
import {
  DELETE as documentDelete,
  GET as documentGet,
  PATCH as documentPatch,
} from "@/app/api/v1/curriculum/documents/[id]/route";
import { POST as documentClonePost } from "@/app/api/v1/curriculum/documents/[id]/clone/route";
import { GET as documentExportGet } from "@/app/api/v1/curriculum/documents/[id]/export/route";
import { POST as documentGeneratePost } from "@/app/api/v1/curriculum/documents/generate/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as membersPost } from "@/app/api/v1/tenant/members/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, createMigrationDb, getDb, withTenantContext } from "@/db";
import { aiQuotaLedger, curriculumDocuments, tenantSubscriptions } from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import type { CurriculumContentJson } from "@/db/schema/types";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { createMockAiProvider } from "@/modules/ai-gateway";
import {
  resetCurriculumAiAdapterForTests,
  setCurriculumAiAdapterForTests,
} from "@/modules/curriculum-admin/service";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

function buildBaseContent(topic: string): CurriculumContentJson {
  return {
    topic,
    grade_level: "VIII",
    cp_summary: "Memahami konsep dasar materi sesuai Permendikdasmen 13/2025.",
    learning_objectives: [`Menjelaskan konsep ${topic} secara runtut.`],
    rpm_modul_ajar: {
      identifikasi: "<p>Peserta didik kelas VIII dengan kesiapan beragam.</p>",
      desain_pembelajaran: "<p>Model Inkuiri terbimbing dengan diskusi kelompok kecil.</p>",
      pengalaman_belajar: {
        memahami: "<p>Mengamati fenomena kontekstual di sekitar sekolah.</p>",
        mengaplikasi: "<p>Menyelesaikan tantangan LKPD tanpa proyektor.</p>",
        merefleksi: "<p>Menyimpulkan konsep utama bersama teman sejawat.</p>",
      },
      asesmen: "<p>Asesmen formatif berbasis rubrik dan 5 butir instrumen.</p>",
    },
    lkpd: {
      judul: `LKPD ${topic}`,
      petunjuk_belajar: "<p>Baca instruksi setiap aktivitas dengan saksama.</p>",
      aktivitas: [
        {
          nomor: 1,
          judul: "Eksplorasi Mandiri",
          instruksi: "<p>Catat hasil pengamatan pada tabel kerja.</p>",
          hasil_yang_diharapkan: "Tabel pengamatan terisi lengkap.",
        },
      ],
    },
    rubrik: {
      skala_penilaian: "Skala 1-4",
      kriteria: [
        {
          aspek: "Pemahaman Konsep",
          indikator_mahir: "Menjelaskan tepat dan lengkap",
          indikator_cakap: "Menjelaskan cukup tepat",
          indikator_berkembang: "Masih memerlukan bimbingan",
          bobot_persen: 100,
        },
      ],
    },
    instrumen: {
      ringkasan: "<p>Instrumen evaluasi formatif.</p>",
      daftar_pertanyaan: [
        {
          nomor: 1,
          jenis: "FORMATIF",
          pertanyaan: "<p>Jelaskan inti materi hari ini.</p>",
          kunci_atau_panduan: "<p>Memuat kata kunci materi.</p>",
        },
      ],
    },
    refleksi: {
      refleksi_guru: ["Apakah alokasi waktu sesuai rencana?"],
      refleksi_peserta_didik: ["Hal baru apa yang dipelajari hari ini?"],
      rencana_tindak_lanjut: "<p>Berikan pengayaan bagi siswa tuntas.</p>",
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

describe("TEST-003 & FR-006/FR-008: Curriculum Documents Chain, AI Generate + Rollback, Shared Library Clone & Cross-Tenant RLS (lokaajar_test)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let teacherA1Cookie = "";
  let teacherA2Cookie = "";
  let subjectAId = "";

  let tenantBId = "";
  let teacherB1Cookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const emailA1 = `m3-a1-${runSuffix}@test.lokaajar.id`;
    const emailA2 = `m3-a2-${runSuffix}@test.lokaajar.id`;
    const emailB1 = `m3-b1-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(emailA1, emailA2, emailB1);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M3 Alpha ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Alpha Satu",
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

    // Add Teacher A2 inside Tenant A
    const addA2Res = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Guru Alpha Dua",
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

    // Switch Teacher A1 to TEACHER active role
    await switchRole(teacherA1Cookie, "TEACHER");

    // Register Tenant B
    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M3 Beta ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Beta Satu",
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
    resetCurriculumAiAdapterForTests();
  });

  afterAll(async () => {
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("verifies FORCE RLS on curriculum_documents, linked PROTA->PROMES->ATP->RPM->LKPD chain, deterministic JP updates, AI generate/rollback/idempotency, Shared Library clone, and cross-tenant isolation", async () => {
    // 1. Verify ENABLE + FORCE ROW LEVEL SECURITY on curriculum_documents
    const migrationHandle = createMigrationDb(process.env.DATABASE_MIGRATION_URL);
    try {
      const rlsRows = await migrationHandle.client<
        { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
      >`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
        FROM pg_catalog.pg_class c
        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'lokaajar_test'
          AND c.relkind = 'r'
          AND c.relname = 'curriculum_documents'
      `;
      expect(rlsRows).toHaveLength(1);
      expect(rlsRows[0]?.relrowsecurity).toBe(true);
      expect(rlsRows[0]?.relforcerowsecurity).toBe(true);
    } finally {
      await migrationHandle.close();
    }

    // 2. Create PROTA -> PROMES -> ATP -> RPM -> LKPD hierarchy chain
    const createChainDoc = async (
      docType: "PROTA" | "PROMES" | "ATP" | "RPM" | "LKPD",
      title: string,
      parentDocId: string | null
    ) => {
      const res = await documentsPost(
        createJsonRequest(
          "http://localhost:3000/api/v1/curriculum/documents",
          "POST",
          {
            subject_id: subjectAId,
            parent_doc_id: parentDocId,
            doc_type: docType,
            title,
            grade_phase: "D",
            effective_weeks: 12,
            jp_per_week: 5,
            pedagogy_model: "Inkuiri",
            graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI"],
            facility_context: "Tanpa proyektor",
            content_json: buildBaseContent(title),
          },
          { cookie: teacherA1Cookie }
        )
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        data: { document: { id: string; total_jp: number; parent_doc_id: string | null } };
      };
      expect(body.data.document.total_jp).toBe(60);
      expect(body.data.document.parent_doc_id).toBe(parentDocId);
      return body.data.document.id;
    };

    const protaId = await createChainDoc("PROTA", "Prota IPA Kelas VIII", null);
    const promesId = await createChainDoc("PROMES", "Promes Ganjil IPA", protaId);
    const atpId = await createChainDoc("ATP", "ATP Getaran dan Gelombang", promesId);
    const rpmId = await createChainDoc("RPM", "RPM Getaran dan Gelombang", atpId);
    const lkpdId = await createChainDoc("LKPD", "LKPD Bandul Sederhana", rpmId);

    // Reject invalid reverse parent link (LKPD -> PROTA)
    const invalidParentRes = await documentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents",
        "POST",
        {
          subject_id: subjectAId,
          parent_doc_id: lkpdId,
          doc_type: "PROTA",
          title: "Prota Invalid Parent",
          grade_phase: "D",
          effective_weeks: 10,
          jp_per_week: 4,
          pedagogy_model: "Inkuiri",
          graduate_dimensions: ["PENALARAN_KRITIS"],
          content_json: buildBaseContent("Invalid"),
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(invalidParentRes.status).toBe(400);

    // 3. PATCH updates effective_weeks & jp_per_week -> deterministic total_jp & XSS sanitization
    const patchRes = await documentPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}`,
        "PATCH",
        {
          effective_weeks: 4,
          jp_per_week: 6,
          reviewed_by_teacher: true,
          visibility: "SHARED_LIBRARY",
          content_json: {
            ...buildBaseContent("Getaran dan Gelombang"),
            rpm_modul_ajar: {
              ...buildBaseContent("Getaran dan Gelombang").rpm_modul_ajar,
              identifikasi: "<p>Terverifikasi</p><script>alert(1)</script>",
            },
          },
        },
        { cookie: teacherA1Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      data: {
        document: {
          total_jp: number;
          visibility: string;
          reviewed_by_teacher: boolean;
          content_json: CurriculumContentJson;
          parent_doc: { id: string; doc_type: string } | null;
          child_docs: { id: string; doc_type: string }[];
        };
      };
    };
    expect(patchBody.data.document.total_jp).toBe(24);
    expect(patchBody.data.document.visibility).toBe("SHARED_LIBRARY");
    expect(patchBody.data.document.reviewed_by_teacher).toBe(true);
    expect(patchBody.data.document.content_json.rpm_modul_ajar.identifikasi).toBe(
      "<p>Terverifikasi</p>"
    );
    expect(patchBody.data.document.parent_doc?.id).toBe(atpId);
    expect(patchBody.data.document.child_docs.map((c) => c.id)).toContain(lkpdId);

    // 4. Shared Library within Tenant A: Teacher A2 sees & clones without mutating original
    const listSharedA2Res = await documentsGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents?scope=shared_library",
        "GET",
        undefined,
        { cookie: teacherA2Cookie }
      )
    );
    expect(listSharedA2Res.status).toBe(200);
    const listSharedA2Body = (await listSharedA2Res.json()) as {
      data: { documents: { id: string; visibility: string }[] };
    };
    expect(listSharedA2Body.data.documents.some((d) => d.id === rpmId)).toBe(true);

    // Teacher A2 cannot mutate Teacher A1's shared document directly (403 FORBIDDEN_ROLE)
    const forbiddenPatchA2 = await documentPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}`,
        "PATCH",
        { title: "Dicoba Diubah Guru Lain" },
        { cookie: teacherA2Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(forbiddenPatchA2.status).toBe(403);

    // Teacher A2 clones into PRIVATE copy
    const cloneRes = await documentClonePost(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}/clone`,
        "POST",
        undefined,
        { cookie: teacherA2Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(cloneRes.status).toBe(201);
    const cloneBody = (await cloneRes.json()) as {
      data: {
        document: {
          id: string;
          title: string;
          visibility: string;
          reviewed_by_teacher: boolean;
          can_edit: boolean;
          parent_doc_id: string | null;
        };
      };
    };
    const clonedDocId = cloneBody.data.document.id;
    expect(clonedDocId).not.toBe(rpmId);
    expect(cloneBody.data.document.visibility).toBe("PRIVATE");
    expect(cloneBody.data.document.reviewed_by_teacher).toBe(false);
    expect(cloneBody.data.document.can_edit).toBe(true);
    // Parent doc (atpId) was PRIVATE to Teacher A1, so clone safely unlinks it
    expect(cloneBody.data.document.parent_doc_id).toBeNull();

    // Verify Teacher A2 can edit their clone without mutating Teacher A1's original
    const editCloneRes = await documentPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${clonedDocId}`,
        "PATCH",
        { title: "Salinan RPM Diedit Guru A2" },
        { cookie: teacherA2Cookie }
      ),
      { params: Promise.resolve({ id: clonedDocId }) }
    );
    expect(editCloneRes.status).toBe(200);

    const checkOriginalRes = await documentGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}`,
        "GET",
        undefined,
        { cookie: teacherA1Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(checkOriginalRes.status).toBe(200);
    const checkOriginalBody = (await checkOriginalRes.json()) as {
      data: { document: { title: string } };
    };
    expect(checkOriginalBody.data.document.title).toBe("RPM Getaran dan Gelombang");

    // 5. Cross-tenant isolation (Tenant B gets 0 rows and 404 on Tenant A's SHARED_LIBRARY doc)
    const listSharedBRes = await documentsGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents?scope=shared_library",
        "GET",
        undefined,
        { cookie: teacherB1Cookie }
      )
    );
    expect(listSharedBRes.status).toBe(200);
    const listSharedBBody = (await listSharedBRes.json()) as {
      data: { documents: { id: string }[] };
    };
    expect(listSharedBBody.data.documents).toHaveLength(0);

    const crossGetRes = await documentGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}`,
        "GET",
        undefined,
        { cookie: teacherB1Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(crossGetRes.status).toBe(404);

    const crossCloneRes = await documentClonePost(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}/clone`,
        "POST",
        undefined,
        { cookie: teacherB1Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(crossCloneRes.status).toBe(404);

    const crossDeleteRes = await documentDelete(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${rpmId}`,
        "DELETE",
        undefined,
        { cookie: teacherB1Cookie }
      ),
      { params: Promise.resolve({ id: rpmId }) }
    );
    expect(crossDeleteRes.status).toBe(404);

    // Fail-closed RLS without app.current_tenant_id returns 0 rows
    const runtimeDb = getDb();
    const noCtxRows = await runtimeDb.select().from(curriculumDocuments);
    expect(noCtxRows).toHaveLength(0);

    // 6. AI Generate with PII scrubbing, Idempotency-Key deduplication, and failure rollback
    setCurriculumAiAdapterForTests(
      createMockAiProvider(async ({ prompt }) => {
        expect(prompt).not.toContain("guru@smpn1.sch.id");
        expect(prompt).not.toContain("081234567890");
        expect(prompt).toContain("[REDACTED_EMAIL]");
        expect(prompt).toContain("[REDACTED_PHONE]");
        return {
          title: "Modul Ajar AI Cahaya & Alat Optik",
          ...buildBaseContent("Cahaya dan Alat Optik"),
        };
      })
    );

    const idemKey = `m3-gen-${runSuffix}`;
    const genRes = await documentGeneratePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents/generate",
        "POST",
        {
          subject_id: subjectAId,
          parent_doc_id: atpId,
          doc_type: "MODUL_AJAR",
          grade_phase: "D",
          grade_level: "VIII",
          topic: "Cahaya dan Alat Optik",
          cp_text: "Memahami sifat cahaya. Kontak guru@smpn1.sch.id",
          effective_weeks: 3,
          jp_per_week: 5,
          pedagogy_model: "Project Based Learning",
          graduate_dimensions: ["PENALARAN_KRITIS", "KREATIVITAS"],
          facility_context: "Tanpa lab lengkap, WA 081234567890",
        },
        {
          cookie: teacherA1Cookie,
          "idempotency-key": idemKey,
        }
      )
    );
    expect(genRes.status).toBe(201);
    const genBody = (await genRes.json()) as {
      data: {
        deduplicated: boolean;
        ai_units_consumed: number;
        remaining_ai_units: number;
        pii_scrubbed_count: number;
        document: {
          id: string;
          is_ai_draft: boolean;
          reviewed_by_teacher: boolean;
          total_jp: number;
        };
      };
    };
    expect(genBody.data.deduplicated).toBe(false);
    expect(genBody.data.ai_units_consumed).toBe(1);
    expect(genBody.data.remaining_ai_units).toBe(99);
    expect(genBody.data.pii_scrubbed_count).toBe(2);
    expect(genBody.data.document.is_ai_draft).toBe(true);
    expect(genBody.data.document.reviewed_by_teacher).toBe(false);
    expect(genBody.data.document.total_jp).toBe(15);

    // Retry with same Idempotency-Key does not deduct a second AI unit
    const genRetryRes = await documentGeneratePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents/generate",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "MODUL_AJAR",
          grade_phase: "D",
          topic: "Cahaya dan Alat Optik",
          effective_weeks: 3,
          jp_per_week: 5,
          graduate_dimensions: ["PENALARAN_KRITIS"],
        },
        {
          cookie: teacherA1Cookie,
          "idempotency-key": idemKey,
        }
      )
    );
    expect(genRetryRes.status).toBe(200);
    const genRetryBody = (await genRetryRes.json()) as {
      data: { deduplicated: boolean; ai_units_consumed: number; remaining_ai_units: number };
    };
    expect(genRetryBody.data.deduplicated).toBe(true);
    expect(genRetryBody.data.ai_units_consumed).toBe(0);
    expect(genRetryBody.data.remaining_ai_units).toBe(99);

    // Provider failure refunds 1 unit atomically
    setCurriculumAiAdapterForTests(
      createMockAiProvider(async () => {
        throw new Error("Simulated LLM outage");
      })
    );
    const failGenRes = await documentGeneratePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents/generate",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "RPM",
          grade_phase: "D",
          topic: "Tekanan Zat",
          effective_weeks: 2,
          jp_per_week: 5,
          graduate_dimensions: ["PENALARAN_KRITIS"],
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(failGenRes.status).toBe(502);
    const failGenBody = (await failGenRes.json()) as { error: { code: string } };
    expect(failGenBody.error.code).toBe("AI_PROVIDER_ERROR_REFUNDED");

    const afterRollback = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.tenant_id, tenantAId),
            eq(tenantSubscriptions.status, "ACTIVE")
          )
        )
        .limit(1);
      const ledgerRows = await tx
        .select({ reason: aiQuotaLedger.reason, delta_units: aiQuotaLedger.delta_units })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      return { balance: sub?.ai_units_balance, ledgerRows };
    });

    expect(afterRollback.balance).toBe(99);
    expect(
      afterRollback.ledgerRows.some((r) => r.reason === "ROLLBACK_FAILURE" && r.delta_units === 1)
    ).toBe(true);

    // 7. Delete test doc by author succeeds
    const deleteRes = await documentDelete(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${protaId}`,
        "DELETE",
        undefined,
        { cookie: teacherA1Cookie }
      ),
      { params: Promise.resolve({ id: protaId }) }
    );
    expect(deleteRes.status).toBe(200);
  }, 45_000);

  it("blocks PROCTOR active_role with 403 FORBIDDEN_ROLE on curriculum list, detail, and export even for SHARED_LIBRARY docs", async () => {
    const sharedRes = await documentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "RPM",
          title: "RPM Bersama Terproteksi Proctor",
          grade_phase: "D",
          effective_weeks: 2,
          jp_per_week: 4,
          pedagogy_model: "Inkuiri",
          graduate_dimensions: ["PENALARAN_KRITIS"],
          visibility: "SHARED_LIBRARY",
          content_json: buildBaseContent("Energi Terbarukan"),
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(sharedRes.status).toBe(201);
    const sharedDocId = ((await sharedRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const proctorEmail = `m3-proctor-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(proctorEmail);

    await switchRole(teacherA1Cookie, "SCHOOL_ADMIN");
    const addProctorRes = await membersPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/tenant/members",
        "POST",
        {
          name: "Pengawas Ujian M3",
          email: proctorEmail,
          password: "ProctorPassword!2026",
          roles: ["PROCTOR"],
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(addProctorRes.status).toBe(201);
    await switchRole(teacherA1Cookie, "TEACHER");

    const proctorSignInRes = await authPost(
      createJsonRequest("http://localhost:3000/api/auth/sign-in/email", "POST", {
        email: proctorEmail,
        password: "ProctorPassword!2026",
      })
    );
    expect(proctorSignInRes.status).toBe(200);
    const proctorCookie = extractSessionCookieHeader(proctorSignInRes.headers.getSetCookie());

    const listRes = await documentsGet(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents?scope=shared_library",
        "GET",
        undefined,
        { cookie: proctorCookie }
      )
    );
    expect(listRes.status).toBe(403);
    expect(((await listRes.json()) as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN_ROLE"
    );

    const detailRes = await documentGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${sharedDocId}`,
        "GET",
        undefined,
        { cookie: proctorCookie }
      ),
      { params: Promise.resolve({ id: sharedDocId }) }
    );
    expect(detailRes.status).toBe(403);
    expect(((await detailRes.json()) as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN_ROLE"
    );

    const exportDocxRes = await documentExportGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${sharedDocId}/export?format=docx`,
        "GET",
        undefined,
        { cookie: proctorCookie }
      ),
      { params: Promise.resolve({ id: sharedDocId }) }
    );
    expect(exportDocxRes.status).toBe(403);
    expect(((await exportDocxRes.json()) as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN_ROLE"
    );

    const exportPdfRes = await documentExportGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/curriculum/documents/${sharedDocId}/export?format=pdf`,
        "GET",
        undefined,
        { cookie: proctorCookie }
      ),
      { params: Promise.resolve({ id: sharedDocId }) }
    );
    expect(exportPdfRes.status).toBe(403);
    expect(((await exportPdfRes.json()) as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN_ROLE"
    );
  }, 30_000);

  it("atomically refunds reserved AI unit (+1 ROLLBACK_FAILURE) when post-AI curriculum persistence fails", async () => {
    const parentRes = await documentsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "ATP",
          title: "ATP Sementara Uji Rollback AI",
          grade_phase: "D",
          effective_weeks: 4,
          jp_per_week: 5,
          pedagogy_model: "Inkuiri",
          graduate_dimensions: ["PENALARAN_KRITIS"],
          content_json: buildBaseContent("ATP Sementara Uji Rollback AI"),
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(parentRes.status).toBe(201);
    const parentId = ((await parentRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const beforeSnapshot = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.tenant_id, tenantAId),
            eq(tenantSubscriptions.status, "ACTIVE")
          )
        )
        .limit(1);
      const ledgerRows = await tx
        .select({ reason: aiQuotaLedger.reason, delta_units: aiQuotaLedger.delta_units })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      return {
        balance: sub?.ai_units_balance ?? -1,
        rollbackCount: ledgerRows.filter((r) => r.reason === "ROLLBACK_FAILURE").length,
      };
    });

    // Simulate concurrent deletion of parent document after AI provider returns a valid draft,
    // forcing curriculum-admin persistence inside the try/catch block to fail and refund +1 unit.
    setCurriculumAiAdapterForTests(
      createMockAiProvider(async () => {
        await withTenantContext(tenantAId, async (tx) => {
          await tx
            .delete(curriculumDocuments)
            .where(
              and(
                eq(curriculumDocuments.id, parentId),
                eq(curriculumDocuments.tenant_id, tenantAId)
              )
            );
        });
        return {
          title: "RPM Uji Rollback Persistensi",
          learning_objectives: ["Menjelaskan konsep energi"],
          rpm_modul_ajar: {
            identifikasi: "<p>Fase D IPA</p>",
            desain_pembelajaran: "<p>Inkuiri terbimbing</p>",
            pengalaman_belajar: {
              memahami: "<p>Mengamati fenomena</p>",
              mengaplikasi: "<p>Eksperimen sederhana</p>",
              merefleksi: "<p>Menyimpulkan konsep</p>",
            },
            asesmen: "<p>Rubrik unjuk kerja</p>",
          },
          lkpd: {
            judul: "LKPD Energi",
            petunjuk_belajar: "<p>Kerjakan berkelompok</p>",
            aktivitas: [
              {
                nomor: 1,
                judul: "Observasi",
                instruksi: "<p>Catat perubahan energi</p>",
                hasil_yang_diharapkan: "<p>Tabel pengamatan terisi</p>",
              },
            ],
          },
          rubrik: {
            skala_penilaian: "1-4",
            kriteria: [
              {
                aspek: "Analisis",
                indikator_mahir: "Sangat tepat",
                indikator_cakap: "Tepat",
                indikator_berkembang: "Perlu bimbingan",
                bobot_persen: 100,
              },
            ],
          },
          instrumen: {
            ringkasan: "<p>Soal formatif</p>",
            daftar_pertanyaan: [
              {
                nomor: 1,
                jenis: "FORMATIF",
                pertanyaan: "<p>Jelaskan hukum kekekalan energi.</p>",
                kunci_atau_panduan: "<p>Energi tidak dapat diciptakan atau dimusnahkan.</p>",
              },
            ],
          },
          refleksi: {
            refleksi_guru: ["<p>Siswa aktif berdiskusi</p>"],
            refleksi_peserta_didik: ["<p>Saya memahami perubahan energi</p>"],
            rencana_tindak_lanjut: "<p>Latihan pengayaan</p>",
          },
        };
      })
    );

    const failedPersistRes = await documentGeneratePost(
      createJsonRequest(
        "http://localhost:3000/api/v1/curriculum/documents/generate",
        "POST",
        {
          subject_id: subjectAId,
          doc_type: "RPM",
          grade_phase: "D",
          parent_doc_id: parentId,
          topic: "Energi dan Perubahannya",
          effective_weeks: 2,
          jp_per_week: 5,
          graduate_dimensions: ["PENALARAN_KRITIS"],
        },
        { cookie: teacherA1Cookie }
      )
    );
    expect(failedPersistRes.status).toBe(500);

    const afterSnapshot = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(
          and(
            eq(tenantSubscriptions.tenant_id, tenantAId),
            eq(tenantSubscriptions.status, "ACTIVE")
          )
        )
        .limit(1);
      const ledgerRows = await tx
        .select({ reason: aiQuotaLedger.reason, delta_units: aiQuotaLedger.delta_units })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      return {
        balance: sub?.ai_units_balance ?? -1,
        rollbackRows: ledgerRows.filter((r) => r.reason === "ROLLBACK_FAILURE"),
      };
    });

    expect(afterSnapshot.balance).toBe(beforeSnapshot.balance);
    expect(afterSnapshot.rollbackRows).toHaveLength(beforeSnapshot.rollbackCount + 1);
    expect(afterSnapshot.rollbackRows.every((r) => r.delta_units === 1)).toBe(true);
  }, 30_000);
});
