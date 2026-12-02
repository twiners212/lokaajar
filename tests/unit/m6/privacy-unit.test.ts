import { describe, expect, it } from "vitest";
import {
  assertTenantStoragePath,
  deleteAllTenantStorageObjects,
  resetStorageClientForTests,
  setStorageBucketAdapterForTests,
  type StorageBucketAdapter,
} from "@/lib/storage";
import { generateSchoolDpaPdf } from "@/modules/privacy/dpa-pdf";
import {
  cancelTenantDeletionSchema,
  dpaTemplateQuerySchema,
  exportTenantPrivacyQuerySchema,
  requestTenantDeletionSchema,
} from "@/modules/privacy/schemas";

const TENANT_A = "01937c8a-0000-7000-8000-0000000000a1";
const TENANT_B = "01937c8a-0000-7000-8000-0000000000b2";

describe("M6A Unit: UU PDP Privacy Schemas, School DPA PDF & Storage Erasure Prefix Isolation", () => {
  it("validates UU PDP privacy Zod .strict() schemas", () => {
    expect(
      requestTenantDeletionSchema.parse({
        password: "MyPassword123!",
        reason: "Sekolah tutup permanen",
      })
    ).toEqual({
      password: "MyPassword123!",
      reason: "Sekolah tutup permanen",
    });

    expect(() =>
      requestTenantDeletionSchema.parse({
        password: "MyPassword123!",
        tenant_id: TENANT_A,
      })
    ).toThrow();

    expect(cancelTenantDeletionSchema.parse({})).toEqual({});
    expect(dpaTemplateQuerySchema.parse({})).toEqual({ format: "pdf" });
    expect(exportTenantPrivacyQuerySchema.parse({ download: "true" })).toEqual({ download: true });
    expect(() => dpaTemplateQuerySchema.parse({ format: "exe" })).toThrow();
  });

  it("generates a valid School DPA PDF document compliant with UU PDP / PP 33/2026", async () => {
    const buffer = await generateSchoolDpaPdf(
      {
        tenant_id: TENANT_A,
        name: "SMP Negeri 1 Nusantara",
        institution_type: "SEKOLAH",
        npsn: "20109999",
        address: "Jl. Pendidikan No. 1, Jakarta",
        principal_name: "Drs. Hendra Wijaya",
        principal_nip: "197001011998031001",
      },
      "2026-12-01T08:00:00.000Z"
    );

    expect(buffer.byteLength).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("deletes ONLY objects inside lokaajar-files/tenants/{tenantId}/ and refuses cross-tenant prefixes", async () => {
    const store = new Map<string, Uint8Array>([
      [`tenants/${TENANT_A}/letterhead/logo.png`, new Uint8Array([1, 2, 3])],
      [`tenants/${TENANT_A}/questions/q1.png`, new Uint8Array([4, 5, 6])],
      [`tenants/${TENANT_B}/letterhead/logo.png`, new Uint8Array([7, 8, 9])],
      [`tenants/${TENANT_B}/exports/rekap.xlsx`, new Uint8Array([10, 11])],
    ]);
    const removedCalls: string[][] = [];

    const mockAdapter: StorageBucketAdapter = {
      async upload() {
        return { data: null, error: null };
      },
      async remove(paths) {
        removedCalls.push([...paths]);
        for (const p of paths) {
          store.delete(p);
        }
        return { data: paths, error: null };
      },
      async createSignedUrl() {
        return { data: null, error: null };
      },
      async list(prefix = "") {
        const cleanPrefix = prefix.replace(/\/+$/, "");
        const childNames = new Map<string, string | null>();

        for (const fullPath of store.keys()) {
          if (!fullPath.startsWith(`${cleanPrefix}/`)) {
            continue;
          }
          const rest = fullPath.slice(cleanPrefix.length + 1);
          const slashIdx = rest.indexOf("/");
          if (slashIdx >= 0) {
            const folder = rest.slice(0, slashIdx);
            if (!childNames.has(folder)) {
              childNames.set(folder, null);
            }
          } else if (rest.length > 0) {
            childNames.set(rest, `id-${fullPath}`);
          }
        }

        return {
          data: Array.from(childNames.entries()).map(([name, id]) => ({ name, id })),
          error: null,
        };
      },
    };

    setStorageBucketAdapterForTests(mockAdapter);
    try {
      expect(() =>
        assertTenantStoragePath(TENANT_A, `tenants/${TENANT_B}/letterhead/logo.png`)
      ).toThrow();
      expect(() =>
        assertTenantStoragePath(TENANT_A, `tenants/${TENANT_A}/../${TENANT_B}/logo.png`)
      ).toThrow();

      await expect(
        deleteAllTenantStorageObjects(TENANT_A, [`tenants/${TENANT_B}/letterhead/logo.png`])
      ).rejects.toThrow();

      const res = await deleteAllTenantStorageObjects(TENANT_A);
      expect(res.removedPaths).toEqual([
        `tenants/${TENANT_A}/letterhead/logo.png`,
        `tenants/${TENANT_A}/questions/q1.png`,
      ]);
      expect(removedCalls).toEqual([
        [`tenants/${TENANT_A}/letterhead/logo.png`, `tenants/${TENANT_A}/questions/q1.png`],
      ]);

      // Tenant B objects remain 100% untouched
      expect(store.has(`tenants/${TENANT_A}/letterhead/logo.png`)).toBe(false);
      expect(store.has(`tenants/${TENANT_A}/questions/q1.png`)).toBe(false);
      expect(store.has(`tenants/${TENANT_B}/letterhead/logo.png`)).toBe(true);
      expect(store.has(`tenants/${TENANT_B}/exports/rekap.xlsx`)).toBe(true);
    } finally {
      resetStorageClientForTests();
    }
  });
});
