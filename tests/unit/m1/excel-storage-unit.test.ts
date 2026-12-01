import ExcelJS from "exceljs";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildStudentImportTemplateBuffer,
  escapeExcelFormulaCell,
  MAX_STUDENT_IMPORT_ROWS,
  parseStudentImportWorkbook,
  STUDENT_IMPORT_TEMPLATE_HEADERS,
} from "@/lib/excel";
import {
  assertTenantStoragePath,
  buildTenantStoragePath,
  createTenantSignedUrl,
  detectMagicBytesFileType,
  MAX_LETTERHEAD_LOGO_BYTES,
  MAX_SIGNED_URL_TTL_SECONDS,
  MAX_STUDENT_IMPORT_XLSX_BYTES,
  resetStorageClientForTests,
  resolveSignedUrlTtlSeconds,
  setStorageBucketAdapterForTests,
  validateUploadedFile,
} from "@/lib/storage";
import {
  createClassroomSchema,
  createSubjectSchema,
  joinByCodeSchema,
  updateTenantSettingsSchema,
} from "@/modules/identity-tenant/master-schemas";

const VALID_PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const VALID_JPG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const VALID_WEBP_HEADER = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const VALID_XLSX_HEADER = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

describe("M1 unit checks: Storage magic-bytes, size bounds, signed URL <=120s, Excel formula escaping & schemas", () => {
  afterEach(() => {
    resetStorageClientForTests();
  });

  it("detects valid PNG, JPG, WebP, and XLSX magic bytes and rejects spoofed files", () => {
    expect(detectMagicBytesFileType(VALID_PNG_HEADER)).toBe("png");
    expect(detectMagicBytesFileType(VALID_JPG_HEADER)).toBe("jpg");
    expect(detectMagicBytesFileType(VALID_WEBP_HEADER)).toBe("webp");
    expect(detectMagicBytesFileType(VALID_XLSX_HEADER)).toBe("xlsx");

    const spoofedText = new TextEncoder().encode("<script>alert(1)</script>");
    expect(detectMagicBytesFileType(spoofedText)).toBeNull();

    // Spoofed .png carrying plain text / script bytes
    expect(() =>
      validateUploadedFile({
        filename: "logo.png",
        mimeType: "image/png",
        bytes: spoofedText,
        allowedTypes: ["png", "jpg", "webp"],
        maxBytes: MAX_LETTERHEAD_LOGO_BYTES,
      })
    ).toThrow(/magic bytes/i);

    // Spoofed .xlsx carrying PNG magic bytes
    expect(() =>
      validateUploadedFile({
        filename: "students.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: VALID_PNG_HEADER,
        allowedTypes: ["xlsx"],
        maxBytes: MAX_STUDENT_IMPORT_XLSX_BYTES,
      })
    ).toThrow(/magic bytes/i);

    // Mismatched MIME header
    expect(() =>
      validateUploadedFile({
        filename: "logo.png",
        mimeType: "text/plain",
        bytes: VALID_PNG_HEADER,
        allowedTypes: ["png", "jpg", "webp"],
        maxBytes: MAX_LETTERHEAD_LOGO_BYTES,
      })
    ).toThrow(/MIME/i);
  });

  it("enforces file size bounds for letterhead logo (2 MB) and student import (5 MB)", () => {
    expect(() =>
      validateUploadedFile({
        filename: "empty.png",
        mimeType: "image/png",
        bytes: new Uint8Array(0),
        allowedTypes: ["png"],
        maxBytes: MAX_LETTERHEAD_LOGO_BYTES,
      })
    ).toThrow(/kosong/i);

    const oversizedLogo = new Uint8Array(MAX_LETTERHEAD_LOGO_BYTES + 1);
    oversizedLogo.set(VALID_PNG_HEADER, 0);
    expect(() =>
      validateUploadedFile({
        filename: "big-logo.png",
        mimeType: "image/png",
        bytes: oversizedLogo,
        allowedTypes: ["png"],
        maxBytes: MAX_LETTERHEAD_LOGO_BYTES,
      })
    ).toThrow(/melebihi batas maksimal/i);

    const oversizedXlsx = new Uint8Array(MAX_STUDENT_IMPORT_XLSX_BYTES + 1);
    oversizedXlsx.set(VALID_XLSX_HEADER, 0);
    expect(() =>
      validateUploadedFile({
        filename: "big-import.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: oversizedXlsx,
        allowedTypes: ["xlsx"],
        maxBytes: MAX_STUDENT_IMPORT_XLSX_BYTES,
      })
    ).toThrow(/melebihi batas maksimal/i);
  });

  it("enforces tenant storage path namespacing and <=120s signed URL cap", async () => {
    const tenantId = "01937c00-0000-7000-8000-000000000001";
    const otherTenantId = "01937c00-0000-7000-8000-000000000002";

    const path = buildTenantStoragePath(tenantId, "letterhead", "png");
    expect(path.startsWith(`tenants/${tenantId}/letterhead/`)).toBe(true);
    expect(path.endsWith(".png")).toBe(true);

    expect(() => assertTenantStoragePath(otherTenantId, path)).toThrow(/ruang tenant/i);
    expect(() =>
      assertTenantStoragePath(tenantId, `tenants/${tenantId}/../${otherTenantId}/x.png`)
    ).toThrow(/ruang tenant/i);

    expect(MAX_SIGNED_URL_TTL_SECONDS).toBe(120);
    expect(resolveSignedUrlTtlSeconds(60)).toBe(60);
    expect(resolveSignedUrlTtlSeconds(300)).toBe(120);
    expect(() => resolveSignedUrlTtlSeconds(0)).toThrow();
    expect(() => resolveSignedUrlTtlSeconds(-10)).toThrow();

    let capturedTtl = 0;
    setStorageBucketAdapterForTests({
      upload: async (objectPath) => ({ data: { path: objectPath }, error: null }),
      remove: async () => ({ data: [], error: null }),
      createSignedUrl: async (objectPath, expiresIn) => {
        capturedTtl = expiresIn;
        return {
          data: { signedUrl: `https://example.supabase.co/signed/${objectPath}?ttl=${expiresIn}` },
          error: null,
        };
      },
    });

    const signed = await createTenantSignedUrl(tenantId, path, 600);
    expect(capturedTtl).toBe(120);
    expect(signed.expiresInSeconds).toBe(120);
  });

  it("escapes Excel formula injection prefixes (=, +, -, @) cleanly", () => {
    expect(escapeExcelFormulaCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeExcelFormulaCell("+1+1")).toBe("'+1+1");
    expect(escapeExcelFormulaCell("-1+1")).toBe("'-1+1");
    expect(escapeExcelFormulaCell("@SUM(1,1)")).toBe("'@SUM(1,1)");
    expect(escapeExcelFormulaCell('  =HYPERLINK("http://evil")')).toBe(
      '\'  =HYPERLINK("http://evil")'
    );
    expect(escapeExcelFormulaCell("\t+2+2")).toBe("'\t+2+2");
    expect(escapeExcelFormulaCell("Budi Santoso")).toBe("Budi Santoso");
    expect(escapeExcelFormulaCell(null)).toBe("");
    expect(escapeExcelFormulaCell(undefined)).toBe("");
  });

  it("builds official student import template and parses rows while enforcing <=1000 row limit", async () => {
    const templateBuffer = await buildStudentImportTemplateBuffer();
    expect(templateBuffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(templateBuffer as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
    const sheet = wb.worksheets[0];
    expect(sheet).toBeDefined();
    const headerValues = [
      sheet?.getRow(1).getCell(1).value,
      sheet?.getRow(1).getCell(2).value,
      sheet?.getRow(1).getCell(3).value,
      sheet?.getRow(1).getCell(4).value,
    ];
    expect(headerValues).toEqual([...STUDENT_IMPORT_TEMPLATE_HEADERS]);

    sheet?.addRow(["Siti Aminah", "VIII A", 2026001, "P"]);
    sheet?.addRow(["Ahmad Fauzi", "VIII A", "", "L"]);
    const populatedBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await parseStudentImportWorkbook(populatedBuffer);
    expect(parsed).toEqual([
      {
        row_number: 2,
        full_name: "Siti Aminah",
        classroom_name: "VIII A",
        student_number: "2026001",
        gender_raw: "P",
      },
      {
        row_number: 3,
        full_name: "Ahmad Fauzi",
        classroom_name: "VIII A",
        student_number: null,
        gender_raw: "L",
      },
    ]);

    // Exceeding 1,000 rows must fail cleanly
    const tooManyWb = new ExcelJS.Workbook();
    const tooManySheet = tooManyWb.addWorksheet("Data Siswa");
    tooManySheet.addRow([...STUDENT_IMPORT_TEMPLATE_HEADERS]);
    for (let i = 1; i <= MAX_STUDENT_IMPORT_ROWS + 1; i += 1) {
      tooManySheet.addRow([`Siswa ${i}`, "VII A", `NIS-${i}`, "L"]);
    }
    const tooManyBuffer = Buffer.from(await tooManyWb.xlsx.writeBuffer());
    await expect(parseStudentImportWorkbook(tooManyBuffer)).rejects.toThrow(/1000/);
  });

  it("enforces strict Zod validation on master schemas", () => {
    expect(
      updateTenantSettingsSchema.safeParse({
        name: "SMP Negeri 1",
        tenant_id: "01937c00-0000-7000-8000-000000000001",
      }).success
    ).toBe(false);

    expect(
      updateTenantSettingsSchema.safeParse({
        npsn: "1234",
      }).success
    ).toBe(false);

    const validJoin = joinByCodeSchema.safeParse({
      join_code: "la-ab12cd",
      name: "Ibu Sari",
      email: "Sari@Sekolah.SCH.ID",
      password: "StrongPassword!2026",
    });
    expect(validJoin.success).toBe(true);
    if (validJoin.success) {
      expect(validJoin.data.join_code).toBe("LA-AB12CD");
      expect(validJoin.data.email).toBe("sari@sekolah.sch.id");
    }

    expect(
      createClassroomSchema.safeParse({
        name: "VII A",
        grade_level: "7",
        phase: "D",
        tenant_id: "01937c00-0000-7000-8000-000000000001",
      }).success
    ).toBe(false);

    expect(
      createSubjectSchema.safeParse({
        code: "mat",
        name: "Matematika",
        default_kktp: 105,
      }).success
    ).toBe(false);
  });
});
