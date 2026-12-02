import "./helpers/test-env";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as switchRolePost } from "@/app/api/v1/auth/switch-role/route";
import {
  GET as questionBanksGet,
  POST as questionBanksPost,
} from "@/app/api/v1/question-banks/route";
import {
  DELETE as questionBankDelete,
  GET as questionBankGet,
  PATCH as questionBankPatch,
} from "@/app/api/v1/question-banks/[bankId]/route";
import {
  GET as questionsGet,
  POST as questionsPost,
} from "@/app/api/v1/question-banks/[bankId]/questions/route";
import {
  DELETE as questionDelete,
  PATCH as questionPatch,
} from "@/app/api/v1/questions/[id]/route";
import { POST as questionMediaPost } from "@/app/api/v1/questions/[id]/media/route";
import { GET as importTemplateGet } from "@/app/api/v1/question-banks/[bankId]/import/template/route";
import { POST as importPreviewPost } from "@/app/api/v1/question-banks/[bankId]/import/preview/route";
import { POST as importCommitPost } from "@/app/api/v1/question-banks/[bankId]/import/commit/route";
import { POST as generateAiPost } from "@/app/api/v1/question-banks/[bankId]/generate-ai/route";
import { POST as subjectsPost } from "@/app/api/v1/subjects/route";
import { POST as registerTenantPost } from "@/app/api/v1/tenants/register/route";
import { closeDbClients, withTenantContext } from "@/db";
import { aiQuotaLedger, tenantSubscriptions } from "@/db/schema";
import { getDbSchemaName } from "@/db/schema/schema-base";
import { resetAuthInstanceForTests } from "@/lib/auth";
import { QUESTION_IMPORT_TEMPLATE_HEADERS } from "@/lib/question-import";
import { resetRateLimitStore } from "@/lib/rate-limit";
import { resetStorageClientForTests, setStorageBucketAdapterForTests } from "@/lib/storage";
import { createMockAiProvider } from "@/modules/ai-gateway";
import {
  MAX_QUESTION_IMAGE_BYTES,
  resetQuestionBankAiAdapterForTests,
  setQuestionBankAiAdapterForTests,
} from "@/modules/question-bank/service";
import {
  cleanupTestFixtures,
  createJsonRequest,
  ensureTestDatabaseReady,
  extractSessionCookieHeader,
} from "./helpers/db-setup";

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function createMultipartFileRequest(url: string, file: File, cookieHeader: string): Request {
  const formData = new FormData();
  formData.append("file", file);
  return new Request(url, {
    method: "POST",
    headers: {
      cookie: cookieHeader,
    },
    body: formData,
  });
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i] ?? 0;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: { name: string; content: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = entry.content;
    const crc = crc32(data);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, data);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildTestDocxBuffer(lines: string[]): Buffer {
  const escapeXml = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const bodyXml = lines
    .map((line) => `<w:p><w:r><w:t>${escapeXml(line)}</w:t></w:r></w:p>`)
    .join("");

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}</w:body>
</w:document>`;

  return buildStoredZip([
    { name: "[Content_Types].xml", content: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", content: Buffer.from(rootRelsXml, "utf8") },
    { name: "word/document.xml", content: Buffer.from(documentXml, "utf8") },
  ]);
}

async function switchRole(
  cookieHeader: string,
  targetRole: "SCHOOL_ADMIN" | "TEACHER" | "PROCTOR"
) {
  const res = await switchRolePost(
    createJsonRequest(
      "http://localhost:3000/api/v1/auth/switch-role",
      "POST",
      { role: targetRole },
      { cookie: cookieHeader }
    )
  );
  expect(res.status).toBe(200);
}

describe("TEST-005 (M2 Question Bank 4-Type CRUD, XSS, Media <=1MB, .xlsx/.docx 0-AI Import, RLS & AI Draft)", () => {
  const createdTenantIds: string[] = [];
  const createdUserEmails: string[] = [];
  const runSuffix = crypto.randomUUID().slice(0, 8);

  let tenantAId = "";
  let tenantACookie = "";
  let tenantASubjectId = "";

  let tenantBId = "";
  let tenantBCookie = "";

  beforeAll(async () => {
    expect(getDbSchemaName()).toBe("lokaajar_test");
    await ensureTestDatabaseReady();

    const adminAEmail = `m2-teacher-a-${runSuffix}@test.lokaajar.id`;
    const adminBEmail = `m2-teacher-b-${runSuffix}@test.lokaajar.id`;
    createdUserEmails.push(adminAEmail, adminBEmail);

    const regARes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M2 A ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Admin A",
        admin_email: adminAEmail,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regARes.status).toBe(201);
    const regABody = (await regARes.json()) as { data: { tenant: { id: string } } };
    tenantAId = regABody.data.tenant.id;
    createdTenantIds.push(tenantAId);
    tenantACookie = extractSessionCookieHeader(regARes.headers.getSetCookie());

    const subARes = await subjectsPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/subjects",
        "POST",
        { code: "IPA", name: "Ilmu Pengetahuan Alam", default_kktp: 75 },
        { cookie: tenantACookie }
      )
    );
    expect(subARes.status).toBe(201);
    const subABody = (await subARes.json()) as { data: { subject: { id: string } } };
    tenantASubjectId = subABody.data.subject.id;

    await switchRole(tenantACookie, "TEACHER");

    const regBRes = await registerTenantPost(
      createJsonRequest("http://localhost:3000/api/v1/tenants/register", "POST", {
        institution_name: `SMP M2 B ${runSuffix}`,
        institution_type: "SEKOLAH",
        levels: ["SMP"],
        admin_name: "Guru Admin B",
        admin_email: adminBEmail,
        password: "StrongPassword!2026",
        initial_roles: ["TEACHER"],
      })
    );
    expect(regBRes.status).toBe(201);
    const regBBody = (await regBRes.json()) as { data: { tenant: { id: string } } };
    tenantBId = regBBody.data.tenant.id;
    createdTenantIds.push(tenantBId);
    tenantBCookie = extractSessionCookieHeader(regBRes.headers.getSetCookie());
    await switchRole(tenantBCookie, "TEACHER");
  }, 30_000);

  beforeEach(() => {
    resetRateLimitStore();
    resetStorageClientForTests();
    resetQuestionBankAiAdapterForTests();
  });

  afterAll(async () => {
    resetStorageClientForTests();
    resetQuestionBankAiAdapterForTests();
    await cleanupTestFixtures({
      tenantIds: createdTenantIds,
      userEmails: createdUserEmails,
    });
    await closeDbClients();
    resetAuthInstanceForTests();
  }, 30_000);

  it("performs 4-type CRUD, sanitizes XSS payloads, enforces <=1MB image + spoofed MIME 422, and isolates cross-tenant RLS", async () => {
    // 1. Create & update bank
    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        {
          subject_id: tenantASubjectId,
          title: "Bank Soal IPA Kelas VIII",
          grade_phase: "D",
          visibility: "PRIVATE",
        },
        { cookie: tenantACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankBody = (await bankRes.json()) as { data: { question_bank: { id: string } } };
    const bankId = bankBody.data.question_bank.id;

    const patchBankRes = await questionBankPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}`,
        "PATCH",
        { title: "Bank Soal IPA Terpadu VIII", visibility: "SHARED_LIBRARY" },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(patchBankRes.status).toBe(200);

    // 2. Create 4 question types including XSS payload
    const mcqRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
        "POST",
        {
          question_type: "MCQ",
          topic_tag: "Struktur Tumbuhan",
          difficulty_label: "MEDIUM",
          weight: 2,
          stem_html: `<p>Fungsi <strong>xilem</strong> adalah...</p><script>alert('xss')</script><img src=x onerror=alert(1)>`,
          options_json: {
            type: "MCQ",
            options: [
              { key: "A", label_html: `<p onclick="steal()">Mengangkut air</p>` },
              { key: "B", label_html: `<a href="javascript:alert(1)">Fotosintesis</a>` },
              { key: "C", label_html: "Respirasi" },
              { key: "D", label_html: "Transpirasi" },
            ],
          },
          answer_key_json: { type: "MCQ", correct_key: "A" },
        },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(mcqRes.status).toBe(201);
    const mcqBody = (await mcqRes.json()) as {
      data: {
        question: {
          id: string;
          stem_html: string;
          options_json: { options: { key: string; label_html: string }[] };
        };
      };
    };
    const mcqId = mcqBody.data.question.id;
    expect(mcqBody.data.question.stem_html).not.toMatch(/<script/i);
    expect(mcqBody.data.question.stem_html).not.toMatch(/onerror/i);
    expect(mcqBody.data.question.stem_html).toContain("<strong>xilem</strong>");
    expect(mcqBody.data.question.options_json.options[0]?.label_html).not.toMatch(/onclick/i);
    expect(mcqBody.data.question.options_json.options[1]?.label_html).not.toMatch(/javascript:/i);

    const shortRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
        "POST",
        {
          question_type: "SHORT_ANSWER",
          topic_tag: "Getaran",
          difficulty_label: "EASY",
          weight: 1,
          stem_html: "<p>Satuan SI untuk frekuensi adalah ____.</p>",
          answer_key_json: {
            type: "SHORT_ANSWER",
            accepted_answers: ["Hertz", "Hz"],
            case_sensitive: false,
          },
        },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(shortRes.status).toBe(201);

    const matchingRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
        "POST",
        {
          question_type: "MATCHING",
          topic_tag: "Organel Sel",
          difficulty_label: "MEDIUM",
          weight: 4,
          stem_html: "<p>Pasangkan organel sel dengan fungsinya.</p>",
          options_json: {
            type: "MATCHING",
            pairs: [
              { pair_id: "p1", premise_html: "Mitokondria", response_html: "Respirasi sel" },
              { pair_id: "p2", premise_html: "Kloroplas", response_html: "Fotosintesis" },
            ],
          },
        },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(matchingRes.status).toBe(201);

    const essayRes = await questionsPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions`,
        "POST",
        {
          question_type: "ESSAY",
          topic_tag: "Gelombang Bunyi",
          difficulty_label: "HARD",
          weight: 10,
          stem_html: "<p>Jelaskan mengapa bunyi tidak merambat di ruang hampa!</p>",
          rubric_text: `<script>alert(1)</script>Sebutkan bunyi adalah gelombang mekanik yang butuh medium.`,
        },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(essayRes.status).toBe(201);
    const essayBody = (await essayRes.json()) as {
      data: { question: { id: string; rubric_text: string } };
    };
    const essayId = essayBody.data.question.id;
    expect(essayBody.data.question.rubric_text).not.toMatch(/<script/i);

    // 3. Filter & cursor pagination
    const listFilteredRes = await questionsGet(
      new Request(
        `http://localhost:3000/api/v1/question-banks/${bankId}/questions?question_type=MCQ&topic_tag=Struktur+Tumbuhan&limit=10`,
        { headers: { cookie: tenantACookie } }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(listFilteredRes.status).toBe(200);
    const listFilteredBody = (await listFilteredRes.json()) as {
      data: { questions: { id: string }[] };
      meta: { pagination: { total: number } };
    };
    expect(listFilteredBody.data.questions.length).toBe(1);
    expect(listFilteredBody.meta.pagination.total).toBe(1);

    // 4. Question media <= 1 MB + spoofed MIME 422
    const spoofedImg = new File(["<script>alert(1)</script>"], "soal.png", { type: "image/png" });
    const spoofedImgRes = await questionMediaPost(
      createMultipartFileRequest(
        `http://localhost:3000/api/v1/questions/${mcqId}/media`,
        spoofedImg,
        tenantACookie
      ),
      { params: Promise.resolve({ id: mcqId }) }
    );
    expect(spoofedImgRes.status).toBe(422);
    const spoofedImgBody = (await spoofedImgRes.json()) as { error: { code: string } };
    expect(spoofedImgBody.error.code).toBe("INVALID_FILE_TYPE");

    const bigImgBytes = new Uint8Array(MAX_QUESTION_IMAGE_BYTES + 32);
    bigImgBytes.set(VALID_PNG_BYTES, 0);
    const bigImgRes = await questionMediaPost(
      createMultipartFileRequest(
        `http://localhost:3000/api/v1/questions/${mcqId}/media`,
        new File([bigImgBytes], "oversized.png", { type: "image/png" }),
        tenantACookie
      ),
      { params: Promise.resolve({ id: mcqId }) }
    );
    expect(bigImgRes.status).toBe(422);

    setStorageBucketAdapterForTests({
      upload: async (objectPath) => ({ data: { path: objectPath }, error: null }),
      remove: async () => ({ data: [], error: null }),
      createSignedUrl: async (objectPath, expiresIn) => ({
        data: {
          signedUrl: `https://storage.test.local/lokaajar-files/${objectPath}?ttl=${expiresIn}`,
        },
        error: null,
      }),
    });

    const validImgRes = await questionMediaPost(
      createMultipartFileRequest(
        `http://localhost:3000/api/v1/questions/${mcqId}/media`,
        new File([VALID_PNG_BYTES], "grafik.png", { type: "image/png" }),
        tenantACookie
      ),
      { params: Promise.resolve({ id: mcqId }) }
    );
    expect(validImgRes.status).toBe(200);
    const validImgBody = (await validImgRes.json()) as {
      data: { media_path: string; signed_url: string; expires_in_seconds: number };
    };
    expect(validImgBody.data.media_path.startsWith(`tenants/${tenantAId}/questions/`)).toBe(true);
    expect(validImgBody.data.expires_in_seconds).toBeLessThanOrEqual(120);

    // 5. Cross-tenant RLS isolation (Tenant B cannot read/write Tenant A even with SHARED_LIBRARY)
    const tenantBBanksRes = await questionBanksGet(
      new Request("http://localhost:3000/api/v1/question-banks", {
        headers: { cookie: tenantBCookie },
      })
    );
    expect(tenantBBanksRes.status).toBe(200);
    const tenantBBanksBody = (await tenantBBanksRes.json()) as {
      data: { question_banks: { id: string }[] };
    };
    expect(tenantBBanksBody.data.question_banks.some((b) => b.id === bankId)).toBe(false);

    const crossGetRes = await questionBankGet(
      new Request(`http://localhost:3000/api/v1/question-banks/${bankId}`, {
        headers: { cookie: tenantBCookie },
      }),
      { params: Promise.resolve({ bankId }) }
    );
    expect(crossGetRes.status).toBe(404);

    const crossPatchQRes = await questionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/questions/${mcqId}`,
        "PATCH",
        { topic_tag: "Dibajak" },
        { cookie: tenantBCookie }
      ),
      { params: Promise.resolve({ id: mcqId }) }
    );
    expect(crossPatchQRes.status).toBe(404);

    const crossDeleteQRes = await questionDelete(
      new Request(`http://localhost:3000/api/v1/questions/${mcqId}`, {
        method: "DELETE",
        headers: { cookie: tenantBCookie },
      }),
      { params: Promise.resolve({ id: mcqId }) }
    );
    expect(crossDeleteQRes.status).toBe(404);

    // 6. Update & delete question and bank
    const patchEssayRes = await questionPatch(
      createJsonRequest(
        `http://localhost:3000/api/v1/questions/${essayId}`,
        "PATCH",
        { weight: 12 },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ id: essayId }) }
    );
    expect(patchEssayRes.status).toBe(200);

    const delEssayRes = await questionDelete(
      new Request(`http://localhost:3000/api/v1/questions/${essayId}`, {
        method: "DELETE",
        headers: { cookie: tenantACookie },
      }),
      { params: Promise.resolve({ id: essayId }) }
    );
    expect(delEssayRes.status).toBe(200);

    const delBankRes = await questionBankDelete(
      new Request(`http://localhost:3000/api/v1/question-banks/${bankId}`, {
        method: "DELETE",
        headers: { cookie: tenantACookie },
      }),
      { params: Promise.resolve({ bankId }) }
    );
    expect(delBankRes.status).toBe(200);
  }, 30_000);

  it("imports .xlsx and .docx consuming 0 AI units and generates AI_DRAFT questions deducting 1 AI unit with Idempotency-Key & rollback", async () => {
    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        {
          subject_id: tenantASubjectId,
          title: "Bank Impor & AI IPA",
          grade_phase: "D",
          visibility: "PRIVATE",
        },
        { cookie: tenantACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const bankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } }).data
      .question_bank.id;

    // 1. Template download
    const tplRes = await importTemplateGet(
      new Request(`http://localhost:3000/api/v1/question-banks/${bankId}/import/template`, {
        headers: { cookie: tenantACookie },
      }),
      { params: Promise.resolve({ bankId }) }
    );
    expect(tplRes.status).toBe(200);
    const tplBytes = new Uint8Array(await tplRes.arrayBuffer());
    expect(tplBytes[0]).toBe(0x50);
    expect(tplBytes[1]).toBe(0x4b);

    // 2. .xlsx import preview + commit (0 AI units)
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Bank Soal");
    sheet.addRow([...QUESTION_IMPORT_TEMPLATE_HEADERS]);
    sheet.addRow([
      "MCQ",
      "Optik",
      "Mudah",
      1,
      "Alat optik untuk melihat benda sangat kecil adalah...",
      "Teleskop",
      "Mikroskop",
      "Periskop",
      "Lup",
      "",
      "B",
      "",
      "",
    ]);
    sheet.addRow([
      "SHORT_ANSWER",
      "Optik",
      "Sedang",
      2,
      "Lensa mata berfungsi memfokuskan cahaya ke ____.",
      "",
      "",
      "",
      "",
      "",
      "Retina",
      "TIDAK",
      "",
    ]);
    const xlsxBuffer = Buffer.from(await wb.xlsx.writeBuffer());
    const xlsxFile = new File([xlsxBuffer], "impor-optik.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const xlsxPreviewRes = await importPreviewPost(
      createMultipartFileRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/import/preview`,
        xlsxFile,
        tenantACookie
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(xlsxPreviewRes.status).toBe(200);
    const xlsxPreviewBody = (await xlsxPreviewRes.json()) as {
      data: { ai_units_consumed: number; valid_count: number; valid_items: unknown[] };
    };
    expect(xlsxPreviewBody.data.ai_units_consumed).toBe(0);
    expect(xlsxPreviewBody.data.valid_count).toBe(2);

    const xlsxCommitRes = await importCommitPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/import/commit`,
        "POST",
        { source: "IMPORT_EXCEL", items: xlsxPreviewBody.data.valid_items },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(xlsxCommitRes.status).toBe(201);
    const xlsxCommitBody = (await xlsxCommitRes.json()) as {
      data: { inserted_count: number; ai_units_consumed: number };
    };
    expect(xlsxCommitBody.data.inserted_count).toBe(2);
    expect(xlsxCommitBody.data.ai_units_consumed).toBe(0);

    // 3. .docx import preview + commit (0 AI units)
    const docxBuffer = buildTestDocxBuffer([
      "1. Proses perubahan wujud dari cair menjadi gas disebut...",
      "Topik: Zat dan Perubahannya",
      "Kesulitan: Mudah",
      "A. Membeku",
      "B. Mencair",
      "C. Menguap",
      "D. Menyublim",
      "Kunci: C",
      "2. [ESSAY] Jelaskan perbedaan perubahan fisika dan kimia!",
      "Topik: Zat dan Perubahannya",
      "Rubrik: Sebutkan terbentuknya zat baru pada perubahan kimia.",
    ]);
    const docxFile = new File([new Uint8Array(docxBuffer)], "impor-zat.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    const docxPreviewRes = await importPreviewPost(
      createMultipartFileRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/import/preview`,
        docxFile,
        tenantACookie
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(docxPreviewRes.status).toBe(200);
    const docxPreviewBody = (await docxPreviewRes.json()) as {
      data: { ai_units_consumed: number; valid_count: number; valid_items: unknown[] };
    };
    expect(docxPreviewBody.data.ai_units_consumed).toBe(0);
    expect(docxPreviewBody.data.valid_count).toBe(2);

    const docxCommitRes = await importCommitPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/import/commit`,
        "POST",
        { source: "IMPORT_WORD", items: docxPreviewBody.data.valid_items },
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(docxCommitRes.status).toBe(201);

    // Confirm 0 AI units consumed after Excel + Word imports
    const balanceBeforeAi = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);
      return sub?.ai_units_balance ?? -1;
    });
    expect(balanceBeforeAi).toBe(100);

    // 4. Generate AI questions (1 AI unit + AI_DRAFT + Idempotency-Key)
    setQuestionBankAiAdapterForTests(
      createMockAiProvider(async () => ({
        questions: [
          {
            question_type: "MCQ",
            topic_tag: "Sistem Pernapasan",
            difficulty_label: "MEDIUM",
            stem_text: "Organ utama tempat pertukaran oksigen dan karbon dioksida adalah...",
            options: [
              { key: "A", text: "Trakea" },
              { key: "B", text: "Bronkus" },
              { key: "C", text: "Alveolus" },
              { key: "D", text: "Laring" },
            ],
            correct_key: "C",
          },
          {
            question_type: "ESSAY",
            topic_tag: "Sistem Pernapasan",
            difficulty_label: "HARD",
            stem_text: "Jelaskan mekanisme pernapasan dada saat inspirasi!",
            rubric_text: "Otot antartulang rusuk berkontraksi, volume rongga dada membesar.",
          },
        ],
      }))
    );

    const idemKey = `m2-qgen-${runSuffix}`;
    const aiRes = await generateAiPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/generate-ai`,
        "POST",
        {
          topic: "Sistem Pernapasan",
          question_count: 2,
          question_types: ["MCQ", "ESSAY"],
          difficulty_label: "MEDIUM",
        },
        { cookie: tenantACookie, "idempotency-key": idemKey }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(aiRes.status).toBe(201);
    const aiBody = (await aiRes.json()) as {
      data: {
        deduplicated: boolean;
        ai_units_consumed: number;
        remaining_ai_units: number;
        inserted_count: number;
        questions: { source: string }[];
      };
    };
    expect(aiBody.data.deduplicated).toBe(false);
    expect(aiBody.data.ai_units_consumed).toBe(1);
    expect(aiBody.data.remaining_ai_units).toBe(99);
    expect(aiBody.data.inserted_count).toBe(2);
    expect(aiBody.data.questions.every((q) => q.source === "AI_DRAFT")).toBe(true);

    // Retry with same Idempotency-Key -> deduplicated, still 99 remaining
    const retryRes = await generateAiPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/generate-ai`,
        "POST",
        {
          topic: "Sistem Pernapasan",
          question_count: 2,
          question_types: ["MCQ", "ESSAY"],
          difficulty_label: "MEDIUM",
        },
        { cookie: tenantACookie, "idempotency-key": idemKey }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(retryRes.status).toBe(200);
    const retryBody = (await retryRes.json()) as {
      data: { deduplicated: boolean; remaining_ai_units: number };
    };
    expect(retryBody.data.deduplicated).toBe(true);
    expect(retryBody.data.remaining_ai_units).toBe(99);

    // 5. Simulate AI provider failure -> 502 + automatic +1 ROLLBACK_FAILURE refund
    setQuestionBankAiAdapterForTests(
      createMockAiProvider(async () => {
        throw new Error("Simulated LLM timeout");
      })
    );
    const failAiRes = await generateAiPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${bankId}/generate-ai`,
        "POST",
        {
          topic: "Sistem Pencernaan",
          question_count: 3,
          question_types: ["MCQ"],
          difficulty_label: "EASY",
        },
        { cookie: tenantACookie, "idempotency-key": `m2-qgen-fail-${runSuffix}` }
      ),
      { params: Promise.resolve({ bankId }) }
    );
    expect(failAiRes.status).toBe(502);
    const failAiBody = (await failAiRes.json()) as { error: { code: string } };
    expect(failAiBody.error.code).toBe("AI_PROVIDER_ERROR_REFUNDED");

    const ledgerSnapshot = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);
      const ledgerRows = await tx
        .select({
          delta_units: aiQuotaLedger.delta_units,
          reason: aiQuotaLedger.reason,
        })
        .from(aiQuotaLedger)
        .where(and(eq(aiQuotaLedger.tenant_id, tenantAId)));
      return {
        balance: sub?.ai_units_balance ?? -1,
        ledgerRows,
      };
    });
    expect(ledgerSnapshot.balance).toBe(99);
    expect(
      ledgerSnapshot.ledgerRows.some((r) => r.reason === "QUESTION_GEN" && r.delta_units === -1)
    ).toBe(true);
    expect(
      ledgerSnapshot.ledgerRows.some((r) => r.reason === "ROLLBACK_FAILURE" && r.delta_units === 1)
    ).toBe(true);
  }, 30_000);

  it("atomically refunds reserved AI unit (+1 ROLLBACK_FAILURE) when AI draft fails createQuestionSchema or sanitizeQuestionPayload", async () => {
    const bankRes = await questionBanksPost(
      createJsonRequest(
        "http://localhost:3000/api/v1/question-banks",
        "POST",
        {
          subject_id: tenantASubjectId,
          title: "Bank Uji Rollback Sanitasi AI",
          grade_phase: "D",
          visibility: "PRIVATE",
        },
        { cookie: tenantACookie }
      )
    );
    expect(bankRes.status).toBe(201);
    const rollbackBankId = ((await bankRes.json()) as { data: { question_bank: { id: string } } })
      .data.question_bank.id;

    const snapshotBefore = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);
      const ledgerRows = await tx
        .select({
          delta_units: aiQuotaLedger.delta_units,
          reason: aiQuotaLedger.reason,
        })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      return {
        balance: sub?.ai_units_balance ?? -1,
        qgenCount: ledgerRows.filter((r) => r.reason === "QUESTION_GEN").length,
        rollbackCount: ledgerRows.filter((r) => r.reason === "ROLLBACK_FAILURE").length,
      };
    });

    // AI draft passes AI schema normalization, then fails sanitizeQuestionPayload (topic becomes empty after XSS stripping)
    setQuestionBankAiAdapterForTests(
      createMockAiProvider(async () => ({
        questions: [
          {
            question_type: "MCQ",
            topic_tag: "<script>alert(1)</script>",
            difficulty_label: "MEDIUM",
            stem_text: "Pertanyaan uji validasi sanitasi draf AI.",
            options: [
              { key: "A", text: "Opsi A" },
              { key: "B", text: "Opsi B" },
              { key: "C", text: "Opsi C" },
              { key: "D", text: "Opsi D" },
            ],
            correct_key: "A",
          },
        ],
      }))
    );

    const invalidDraftRes = await generateAiPost(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${rollbackBankId}/generate-ai`,
        "POST",
        {
          topic: "Uji Sanitasi",
          question_count: 1,
          question_types: ["MCQ"],
          difficulty_label: "MEDIUM",
        },
        {
          cookie: tenantACookie,
          "idempotency-key": `m2-qgen-sanitize-fail-${runSuffix}`,
        }
      ),
      { params: Promise.resolve({ bankId: rollbackBankId }) }
    );
    expect(invalidDraftRes.status).toBe(400);
    const invalidDraftBody = (await invalidDraftRes.json()) as { error: { code: string } };
    expect(invalidDraftBody.error.code).toBe("VALIDATION_ERROR");

    const snapshotAfter = await withTenantContext(tenantAId, async (tx) => {
      const [sub] = await tx
        .select({ ai_units_balance: tenantSubscriptions.ai_units_balance })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenant_id, tenantAId))
        .limit(1);
      const ledgerRows = await tx
        .select({
          delta_units: aiQuotaLedger.delta_units,
          reason: aiQuotaLedger.reason,
        })
        .from(aiQuotaLedger)
        .where(eq(aiQuotaLedger.tenant_id, tenantAId));
      return {
        balance: sub?.ai_units_balance ?? -1,
        qgenRows: ledgerRows.filter((r) => r.reason === "QUESTION_GEN"),
        rollbackRows: ledgerRows.filter((r) => r.reason === "ROLLBACK_FAILURE"),
      };
    });

    expect(snapshotAfter.balance).toBe(snapshotBefore.balance);
    expect(snapshotAfter.qgenRows).toHaveLength(snapshotBefore.qgenCount + 1);
    expect(snapshotAfter.rollbackRows).toHaveLength(snapshotBefore.rollbackCount + 1);
    expect(snapshotAfter.rollbackRows.every((r) => r.delta_units === 1)).toBe(true);

    const listRes = await questionsGet(
      createJsonRequest(
        `http://localhost:3000/api/v1/question-banks/${rollbackBankId}/questions`,
        "GET",
        undefined,
        { cookie: tenantACookie }
      ),
      { params: Promise.resolve({ bankId: rollbackBankId }) }
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { data: { questions: unknown[] } };
    expect(listBody.data.questions).toHaveLength(0);
  }, 30_000);
});
