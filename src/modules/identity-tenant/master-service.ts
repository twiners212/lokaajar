import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { getDb, withTenantContext, type LokaAjarDbTransaction } from "../../db";
import {
  academicYears,
  authAccounts,
  authSessions,
  authUsers,
  classrooms,
  curriculumCpReferences,
  students,
  subjects,
  subscriptionPlans,
  tenantAuditLogs,
  tenantMemberships,
  tenants,
  tenantSubscriptions,
} from "../../db/schema";
import { getDbSchemaName } from "../../db/schema/schema-base";
import type {
  CurriculumPhase,
  StaffRole,
  StudentGender,
  TenantLevelOption,
} from "../../db/schema/types";
import { getAuth } from "../../lib/auth";
import { parseStudentImportWorkbook } from "../../lib/excel";
import { logger } from "../../lib/logger";
import {
  createTenantSignedUrl,
  deleteTenantStorageFile,
  MAX_LETTERHEAD_LOGO_BYTES,
  MAX_STUDENT_IMPORT_XLSX_BYTES,
  uploadTenantStorageFile,
  validateUploadedFile,
} from "../../lib/storage";
import { generateUuidV7, isValidUuid } from "../../lib/uuid";
import { validatePasswordStrength } from "./password-policy";
import type {
  CommitStudentImportInput,
  CpReferenceQueryInput,
  CreateClassroomInput,
  CreateStudentInput,
  CreateSubjectInput,
  JoinByCodeInput,
  ListStudentsQueryInput,
  UpdateClassroomInput,
  UpdateStudentInput,
  UpdateSubjectInput,
  UpdateTenantSettingsInput,
} from "./master-schemas";
import { IdentityTenantError, type VerifiedStaffContext } from "./session-guard";

const JOIN_CODE_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export async function readMultipartUploadFile(
  request: Request,
  fieldName = "file"
): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Permintaan harus berupa multipart/form-data yang valid.",
      400
    );
  }

  const entry = formData.get(fieldName);
  if (!entry || typeof entry === "string" || typeof entry.arrayBuffer !== "function") {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      `Field '${fieldName}' wajib berupa berkas.`,
      400,
      [{ field: fieldName, issue: "Berkas unggahan wajib disertakan" }]
    );
  }

  const buffer = await entry.arrayBuffer();
  return {
    filename: typeof entry.name === "string" ? entry.name : "upload.bin",
    mimeType: typeof entry.type === "string" ? entry.type : "",
    bytes: new Uint8Array(buffer),
  };
}

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === "string") {
      return nested;
    }
  }
  return undefined;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function generateSchoolJoinCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(
    bytes,
    (b) => JOIN_CODE_CHARSET[b % JOIN_CODE_CHARSET.length] ?? "A"
  ).join("");
  return `LA-${suffix}`;
}

function buildAuthForwardHeaders(sourceHeaders: Headers): Headers {
  const forwarded = new Headers();
  for (const headerName of ["user-agent", "x-forwarded-for", "x-real-ip"]) {
    const value = sourceHeaders.get(headerName);
    if (value) {
      forwarded.set(headerName, value);
    }
  }
  return forwarded;
}

async function lockTenantRow(tx: LokaAjarDbTransaction, tenantId: string) {
  const [tenantRow] = await tx
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .for("update")
    .limit(1);

  if (!tenantRow) {
    throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
  }
  return tenantRow;
}

async function assertTeacherQuotaAvailable(
  tx: LokaAjarDbTransaction,
  tenantId: string
): Promise<void> {
  const [subRow] = await tx
    .select({
      maxTeachers: subscriptionPlans.max_teachers,
      currentPeriodEnd: tenantSubscriptions.current_period_end,
    })
    .from(tenantSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.plan_id))
    .where(
      and(eq(tenantSubscriptions.tenant_id, tenantId), eq(tenantSubscriptions.status, "ACTIVE"))
    )
    .limit(1);

  if (!subRow || subRow.currentPeriodEnd.getTime() <= Date.now()) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      "Paket langganan aktif sekolah tidak ditemukan atau telah berakhir. Silakan perpanjang di menu Langganan.",
      422
    );
  }

  const countRows = await tx
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(tenantMemberships)
    .where(and(eq(tenantMemberships.tenant_id, tenantId), eq(tenantMemberships.is_active, true)));

  const activeCount = countRows[0]?.total ?? 0;
  if (activeCount >= subRow.maxTeachers) {
    throw new IdentityTenantError(
      "TENANT_QUOTA_EXCEEDED",
      `Kuota maksimal guru/staf (${subRow.maxTeachers}) pada paket aktif telah tercapai.`,
      422
    );
  }
}

async function recordAuditLog(
  tx: LokaAjarDbTransaction,
  params: {
    tenantId: string;
    actorUserId: string | null;
    action: string;
    targetEntity: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(tenantAuditLogs).values({
    id: generateUuidV7(),
    tenant_id: params.tenantId,
    actor_user_id: params.actorUserId,
    action: params.action,
    target_entity: params.targetEntity,
    target_id: params.targetId ?? null,
    metadata: params.metadata ?? {},
  });
}

async function resolveLogoSignedUrl(
  tenantId: string,
  letterheadLogoPath: string | null
): Promise<string | null> {
  if (!letterheadLogoPath) {
    return null;
  }
  try {
    const { signedUrl } = await createTenantSignedUrl(tenantId, letterheadLogoPath, 120);
    return signedUrl;
  } catch (error) {
    logger.warn({
      module: "identity-tenant",
      event: "letterhead_signed_url_failed",
      tenant_id: tenantId,
      error,
    });
    return null;
  }
}

export async function getTenantSettings(context: VerifiedStaffContext) {
  const result = await withTenantContext(context.tenantId, async (tx) => {
    const [tenantRow] = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        institution_type: tenants.institution_type,
        levels: tenants.levels,
        npsn: tenants.npsn,
        address: tenants.address,
        principal_name: tenants.principal_name,
        principal_nip: tenants.principal_nip,
        letterhead_logo_path: tenants.letterhead_logo_path,
        join_code: tenants.join_code,
        join_code_enabled: tenants.join_code_enabled,
        status: tenants.status,
      })
      .from(tenants)
      .where(eq(tenants.id, context.tenantId))
      .limit(1);

    if (!tenantRow) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    const [academicYearRow] = await tx
      .select({
        id: academicYears.id,
        label: academicYears.label,
        active_semester: academicYears.active_semester,
        is_current: academicYears.is_current,
      })
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    return {
      tenant: tenantRow,
      academic_year: academicYearRow ?? null,
    };
  });

  const letterheadLogoUrl = await resolveLogoSignedUrl(
    context.tenantId,
    result.tenant.letterhead_logo_path
  );

  return {
    ...result,
    letterhead_logo_url: letterheadLogoUrl,
  };
}

export async function updateTenantSettings(
  context: VerifiedStaffContext,
  input: UpdateTenantSettingsInput
) {
  const updated = await withTenantContext(context.tenantId, async (tx) => {
    const currentTenant = await lockTenantRow(tx, context.tenantId);

    const nextJoinCodeEnabled =
      input.join_code_enabled !== undefined
        ? input.join_code_enabled
        : currentTenant.join_code_enabled;

    let nextJoinCode = input.join_code !== undefined ? input.join_code : currentTenant.join_code;

    if (nextJoinCodeEnabled && !nextJoinCode) {
      if (input.join_code === null) {
        throw new IdentityTenantError(
          "VALIDATION_ERROR",
          "Kode gabung tidak boleh dikosongkan saat Kode Gabung Sekolah diaktifkan.",
          400,
          [{ field: "join_code", issue: "Wajib diisi saat kode gabung aktif" }]
        );
      }
      nextJoinCode = generateSchoolJoinCode();
    }

    const tenantPatch: Partial<typeof tenants.$inferInsert> = {
      updated_at: new Date(),
    };

    if (input.name !== undefined) tenantPatch.name = input.name;
    if (input.institution_type !== undefined) {
      tenantPatch.institution_type = input.institution_type;
    }
    if (input.levels !== undefined) {
      tenantPatch.levels = Array.from(new Set(input.levels));
    }
    if (input.npsn !== undefined) tenantPatch.npsn = input.npsn;
    if (input.address !== undefined) tenantPatch.address = input.address;
    if (input.principal_name !== undefined) tenantPatch.principal_name = input.principal_name;
    if (input.principal_nip !== undefined) tenantPatch.principal_nip = input.principal_nip;
    if (input.join_code !== undefined || (nextJoinCodeEnabled && !currentTenant.join_code)) {
      tenantPatch.join_code = nextJoinCode;
    }
    if (input.join_code_enabled !== undefined) {
      tenantPatch.join_code_enabled = nextJoinCodeEnabled;
    }

    let updatedTenant;
    try {
      const [row] = await tx
        .update(tenants)
        .set(tenantPatch)
        .where(eq(tenants.id, context.tenantId))
        .returning({
          id: tenants.id,
          name: tenants.name,
          institution_type: tenants.institution_type,
          levels: tenants.levels,
          npsn: tenants.npsn,
          address: tenants.address,
          principal_name: tenants.principal_name,
          principal_nip: tenants.principal_nip,
          letterhead_logo_path: tenants.letterhead_logo_path,
          join_code: tenants.join_code,
          join_code_enabled: tenants.join_code_enabled,
          status: tenants.status,
        });
      updatedTenant = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Kode gabung sekolah sudah digunakan oleh sekolah lain.",
          409
        );
      }
      throw error;
    }

    if (!updatedTenant) {
      throw new IdentityTenantError("NOT_FOUND", "Instansi sekolah tidak ditemukan.", 404);
    }

    let [currentAcademicYear] = await tx
      .select({
        id: academicYears.id,
        label: academicYears.label,
        active_semester: academicYears.active_semester,
        is_current: academicYears.is_current,
      })
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    if (input.academic_year_label !== undefined || input.active_semester !== undefined) {
      if (
        input.academic_year_label &&
        (!currentAcademicYear || currentAcademicYear.label !== input.academic_year_label)
      ) {
        if (currentAcademicYear) {
          await tx
            .update(academicYears)
            .set({ is_current: false, updated_at: new Date() })
            .where(
              and(
                eq(academicYears.id, currentAcademicYear.id),
                eq(academicYears.tenant_id, context.tenantId)
              )
            );
        }

        const [existingTarget] = await tx
          .select({
            id: academicYears.id,
            active_semester: academicYears.active_semester,
          })
          .from(academicYears)
          .where(
            and(
              eq(academicYears.tenant_id, context.tenantId),
              eq(academicYears.label, input.academic_year_label)
            )
          )
          .limit(1);

        if (existingTarget) {
          const [activated] = await tx
            .update(academicYears)
            .set({
              is_current: true,
              active_semester: input.active_semester ?? existingTarget.active_semester,
              updated_at: new Date(),
            })
            .where(
              and(
                eq(academicYears.id, existingTarget.id),
                eq(academicYears.tenant_id, context.tenantId)
              )
            )
            .returning({
              id: academicYears.id,
              label: academicYears.label,
              active_semester: academicYears.active_semester,
              is_current: academicYears.is_current,
            });
          currentAcademicYear = activated;
        } else {
          const [created] = await tx
            .insert(academicYears)
            .values({
              id: generateUuidV7(),
              tenant_id: context.tenantId,
              label: input.academic_year_label,
              active_semester: input.active_semester ?? 1,
              is_current: true,
            })
            .returning({
              id: academicYears.id,
              label: academicYears.label,
              active_semester: academicYears.active_semester,
              is_current: academicYears.is_current,
            });
          currentAcademicYear = created;
        }
      } else if (currentAcademicYear && input.active_semester !== undefined) {
        const [updatedYear] = await tx
          .update(academicYears)
          .set({
            active_semester: input.active_semester,
            updated_at: new Date(),
          })
          .where(
            and(
              eq(academicYears.id, currentAcademicYear.id),
              eq(academicYears.tenant_id, context.tenantId)
            )
          )
          .returning({
            id: academicYears.id,
            label: academicYears.label,
            active_semester: academicYears.active_semester,
            is_current: academicYears.is_current,
          });
        currentAcademicYear = updatedYear;
      }
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "SETTINGS_UPDATED",
      targetEntity: "tenants",
      targetId: context.tenantId,
      metadata: {
        updated_fields: Object.keys(input),
      },
    });

    return {
      tenant: updatedTenant,
      academic_year: currentAcademicYear ?? null,
    };
  });

  const letterheadLogoUrl = await resolveLogoSignedUrl(
    context.tenantId,
    updated.tenant.letterhead_logo_path
  );

  return {
    ...updated,
    letterhead_logo_url: letterheadLogoUrl,
  };
}

export async function uploadTenantLetterheadLogo(
  context: VerifiedStaffContext,
  file: { filename: string; mimeType: string; bytes: Uint8Array }
) {
  const validated = validateUploadedFile({
    filename: file.filename,
    mimeType: file.mimeType,
    bytes: file.bytes,
    allowedTypes: ["png", "jpg", "webp"],
    maxBytes: MAX_LETTERHEAD_LOGO_BYTES,
  });

  const uploaded = await uploadTenantStorageFile({
    tenantId: context.tenantId,
    category: "letterhead",
    extension: validated.extension,
    mimeType: validated.mimeType,
    bytes: validated.bytes,
  });

  let previousPath: string | null = null;

  try {
    previousPath = await withTenantContext(context.tenantId, async (tx) => {
      const currentTenant = await lockTenantRow(tx, context.tenantId);
      const oldPath = currentTenant.letterhead_logo_path;

      await tx
        .update(tenants)
        .set({
          letterhead_logo_path: uploaded.path,
          updated_at: new Date(),
        })
        .where(eq(tenants.id, context.tenantId));

      await recordAuditLog(tx, {
        tenantId: context.tenantId,
        actorUserId: context.userId,
        action: "LETTERHEAD_UPDATED",
        targetEntity: "tenants",
        targetId: context.tenantId,
        metadata: {
          file_type: validated.detectedType,
          size_bytes: validated.bytes.byteLength,
        },
      });

      return oldPath;
    });
  } catch (error) {
    // Roll back newly uploaded object if database update fails
    await deleteTenantStorageFile(context.tenantId, uploaded.path).catch(() => undefined);
    throw error;
  }

  if (previousPath && previousPath !== uploaded.path) {
    await deleteTenantStorageFile(context.tenantId, previousPath).catch(() => undefined);
  }

  const signed = await createTenantSignedUrl(context.tenantId, uploaded.path, 120);

  return {
    letterhead_logo_path: uploaded.path,
    signed_url: signed.signedUrl,
    expires_in_seconds: signed.expiresInSeconds,
  };
}

interface JoinCodeLookupRow {
  tenant_id: string;
  name: string;
  status: string;
  join_code_enabled: boolean;
}

export async function joinTenantByCode(input: JoinByCodeInput, request: Request) {
  const passwordCheck = validatePasswordStrength(input.password, input.email);
  if (!passwordCheck.valid) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      passwordCheck.message ?? "Kata sandi tidak valid.",
      400,
      [{ field: "password", issue: passwordCheck.message ?? "Kata sandi lemah" }]
    );
  }

  const db = getDb();
  const schemaName = getDbSchemaName();
  const fnIdentifier = sql.raw(`"${schemaName}"."resolve_tenant_by_join_code"`);
  const lookupResult = await db.execute(
    sql`SELECT tenant_id, name, status, join_code_enabled FROM ${fnIdentifier}(${input.join_code})`
  );
  const lookupRows = lookupResult as unknown as JoinCodeLookupRow[];
  const targetTenant = lookupRows[0];

  if (!targetTenant) {
    throw new IdentityTenantError(
      "NOT_FOUND",
      "Kode gabung sekolah tidak ditemukan atau sedang dinonaktifkan.",
      404
    );
  }

  const [existingUser] = await db
    .select({
      id: authUsers.id,
      name: authUsers.name,
      email: authUsers.email,
    })
    .from(authUsers)
    .where(eq(authUsers.email, input.email))
    .limit(1);

  let verifiedExistingPassword = false;
  let newPasswordHash: string | null = null;

  if (existingUser) {
    const [credentialAccount] = await db
      .select({
        password_hash: authAccounts.password_hash,
      })
      .from(authAccounts)
      .where(
        and(eq(authAccounts.user_id, existingUser.id), eq(authAccounts.provider_id, "credential"))
      )
      .limit(1);

    if (!credentialAccount?.password_hash) {
      throw new IdentityTenantError(
        "UNAUTHORIZED",
        "Email sudah terdaftar tanpa kredensial kata sandi yang cocok.",
        401
      );
    }

    verifiedExistingPassword = await verifyPassword({
      hash: credentialAccount.password_hash,
      password: input.password,
    });
    if (!verifiedExistingPassword) {
      throw new IdentityTenantError(
        "UNAUTHORIZED",
        "Email sudah terdaftar dan kata sandi tidak cocok.",
        401
      );
    }
  } else {
    newPasswordHash = await hashPassword(input.password);
  }

  const joinResult = await withTenantContext(targetTenant.tenant_id, async (tx) => {
    const lockedTenant = await lockTenantRow(tx, targetTenant.tenant_id);
    if (
      lockedTenant.status !== "ACTIVE" ||
      !lockedTenant.join_code_enabled ||
      lockedTenant.join_code !== input.join_code
    ) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Kode gabung sekolah tidak ditemukan atau sedang dinonaktifkan.",
        404
      );
    }

    let userId: string;
    let userName: string;

    if (existingUser) {
      const [existingMembership] = await tx
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenant_id, targetTenant.tenant_id),
            eq(tenantMemberships.user_id, existingUser.id)
          )
        )
        .limit(1);

      if (existingMembership) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Akun Anda sudah terdaftar di sekolah ini.",
          409
        );
      }

      await assertTeacherQuotaAvailable(tx, targetTenant.tenant_id);
      userId = existingUser.id;
      userName = existingUser.name;
    } else {
      await assertTeacherQuotaAvailable(tx, targetTenant.tenant_id);

      const candidateUserId = generateUuidV7();
      const [insertedUser] = await tx
        .insert(authUsers)
        .values({
          id: candidateUserId,
          email: input.email,
          email_verified: false,
          name: input.name,
        })
        .onConflictDoNothing({ target: authUsers.email })
        .returning({ id: authUsers.id, name: authUsers.name });

      if (!insertedUser || !newPasswordHash) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Email sudah terdaftar. Silakan masukkan kata sandi akun tersebut.",
          409
        );
      }

      userId = insertedUser.id;
      userName = insertedUser.name;

      await tx.insert(authAccounts).values({
        id: generateUuidV7(),
        user_id: userId,
        provider_id: "credential",
        account_id: userId,
        password_hash: newPasswordHash,
      });
    }

    const membershipId = generateUuidV7();
    const roles: StaffRole[] = ["TEACHER"];

    try {
      await tx.insert(tenantMemberships).values({
        id: membershipId,
        tenant_id: targetTenant.tenant_id,
        user_id: userId,
        roles,
        nip_or_id: input.nip_or_id,
        is_active: true,
      });
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Akun Anda sudah terdaftar di sekolah ini.",
          409
        );
      }
      throw error;
    }

    await recordAuditLog(tx, {
      tenantId: targetTenant.tenant_id,
      actorUserId: userId,
      action: "TEACHER_JOINED_BY_CODE",
      targetEntity: "tenant_memberships",
      targetId: membershipId,
      metadata: {
        roles,
        is_existing_user: Boolean(existingUser),
      },
    });

    return {
      tenant: {
        id: lockedTenant.id,
        name: lockedTenant.name,
        status: lockedTenant.status,
      },
      user: {
        id: userId,
        email: input.email,
        name: userName,
      },
      membership: {
        id: membershipId,
        roles,
        active_role: "TEACHER" as StaffRole,
        is_active: true,
      },
    };
  });

  const signInResponse = await getAuth().api.signInEmail({
    body: {
      email: input.email,
      password: input.password,
    },
    headers: buildAuthForwardHeaders(request.headers),
    asResponse: true,
  });

  if (!signInResponse.ok) {
    logger.error({
      module: "identity-tenant",
      event: "join_by_code_signin_failed",
      tenant_id: joinResult.tenant.id,
      status_code: signInResponse.status,
    });
    throw new IdentityTenantError(
      "INTERNAL_ERROR",
      "Berhasil bergabung ke sekolah, namun gagal membuat sesi masuk.",
      500
    );
  }

  const setCookies =
    typeof signInResponse.headers.getSetCookie === "function"
      ? signInResponse.headers.getSetCookie()
      : [];

  // Ensure the newly created session targets the joined tenant & TEACHER role even for multi-school users
  const cookieHeader = setCookies
    .map((header) => header.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.includes("="))
    .join("; ");

  if (cookieHeader) {
    const createdSession = await getAuth().api.getSession({
      headers: new Headers({ cookie: cookieHeader }),
    });
    const sessionId = createdSession?.session?.id;
    if (sessionId) {
      await db
        .update(authSessions)
        .set({
          active_tenant_id: joinResult.tenant.id,
          active_role: "TEACHER",
          updated_at: new Date(),
        })
        .where(and(eq(authSessions.id, sessionId), eq(authSessions.user_id, joinResult.user.id)));
    }
  }

  return {
    ...joinResult,
    setCookies,
    createdNewUser: !existingUser,
  };
}

export async function listCpReferences(query: CpReferenceQueryInput) {
  const db = getDb();
  const conditions = [];

  if (query.level) {
    conditions.push(eq(curriculumCpReferences.education_level, query.level));
  }
  if (query.phase) {
    conditions.push(eq(curriculumCpReferences.phase, query.phase));
  }
  if (query.subject) {
    conditions.push(
      ilike(curriculumCpReferences.subject_name, `%${escapeLikePattern(query.subject)}%`)
    );
  }

  const items = await db
    .select({
      id: curriculumCpReferences.id,
      regulation_code: curriculumCpReferences.regulation_code,
      education_level: curriculumCpReferences.education_level,
      phase: curriculumCpReferences.phase,
      subject_name: curriculumCpReferences.subject_name,
      element_name: curriculumCpReferences.element_name,
      cp_text: curriculumCpReferences.cp_text,
      graduate_dimensions: curriculumCpReferences.graduate_dimensions,
      version: curriculumCpReferences.version,
    })
    .from(curriculumCpReferences)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(curriculumCpReferences.education_level),
      asc(curriculumCpReferences.phase),
      asc(curriculumCpReferences.subject_name),
      asc(curriculumCpReferences.element_name)
    );

  return { items };
}

export async function listClassrooms(context: VerifiedStaffContext, academicYearId?: string) {
  if (academicYearId !== undefined && !isValidUuid(academicYearId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID tahun ajaran tidak valid.", 400, [
      { field: "academic_year_id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const conditions = [eq(classrooms.tenant_id, context.tenantId)];
    if (academicYearId) {
      conditions.push(eq(classrooms.academic_year_id, academicYearId));
    }

    const rows = await tx
      .select({
        id: classrooms.id,
        academic_year_id: classrooms.academic_year_id,
        academic_year_label: academicYears.label,
        is_current_year: academicYears.is_current,
        name: classrooms.name,
        grade_level: classrooms.grade_level,
        phase: classrooms.phase,
        homeroom_teacher_id: classrooms.homeroom_teacher_id,
        created_at: classrooms.created_at,
        updated_at: classrooms.updated_at,
      })
      .from(classrooms)
      .innerJoin(academicYears, eq(academicYears.id, classrooms.academic_year_id))
      .where(and(...conditions))
      .orderBy(asc(classrooms.name));

    return { classrooms: rows };
  });
}

async function assertHomeroomTeacherInTenant(
  tx: LokaAjarDbTransaction,
  tenantId: string,
  teacherId: string
): Promise<void> {
  const [membership] = await tx
    .select({ id: tenantMemberships.id })
    .from(tenantMemberships)
    .where(
      and(
        eq(tenantMemberships.tenant_id, tenantId),
        eq(tenantMemberships.user_id, teacherId),
        eq(tenantMemberships.is_active, true)
      )
    )
    .limit(1);

  if (!membership) {
    throw new IdentityTenantError(
      "VALIDATION_ERROR",
      "Wali kelas harus merupakan staf aktif pada sekolah ini.",
      400,
      [{ field: "homeroom_teacher_id", issue: "Staf tidak ditemukan atau nonaktif" }]
    );
  }
}

export async function createClassroom(context: VerifiedStaffContext, input: CreateClassroomInput) {
  return withTenantContext(context.tenantId, async (tx) => {
    let targetYearId = input.academic_year_id;
    if (targetYearId) {
      const [yearRow] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(eq(academicYears.id, targetYearId), eq(academicYears.tenant_id, context.tenantId))
        )
        .limit(1);

      if (!yearRow) {
        throw new IdentityTenantError("NOT_FOUND", "Tahun ajaran tidak ditemukan.", 404);
      }
    } else {
      const [currentYear] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(
          and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true))
        )
        .limit(1);

      if (!currentYear) {
        throw new IdentityTenantError(
          "NOT_FOUND",
          "Tahun ajaran aktif belum dikonfigurasi untuk sekolah ini.",
          404
        );
      }
      targetYearId = currentYear.id;
    }

    if (input.homeroom_teacher_id) {
      await assertHomeroomTeacherInTenant(tx, context.tenantId, input.homeroom_teacher_id);
    }

    const classroomId = generateUuidV7();
    let created;
    try {
      const [row] = await tx
        .insert(classrooms)
        .values({
          id: classroomId,
          tenant_id: context.tenantId,
          academic_year_id: targetYearId,
          name: input.name,
          grade_level: input.grade_level,
          phase: input.phase,
          homeroom_teacher_id: input.homeroom_teacher_id ?? null,
        })
        .returning({
          id: classrooms.id,
          academic_year_id: classrooms.academic_year_id,
          name: classrooms.name,
          grade_level: classrooms.grade_level,
          phase: classrooms.phase,
          homeroom_teacher_id: classrooms.homeroom_teacher_id,
          created_at: classrooms.created_at,
          updated_at: classrooms.updated_at,
        });
      created = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Nama kelas sudah terdaftar pada tahun ajaran ini.",
          409
        );
      }
      throw error;
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CLASSROOM_CREATED",
      targetEntity: "classrooms",
      targetId: classroomId,
      metadata: { name: input.name, phase: input.phase },
    });

    return { classroom: created };
  });
}

export async function updateClassroom(
  context: VerifiedStaffContext,
  classroomId: string,
  input: UpdateClassroomInput
) {
  if (!isValidUuid(classroomId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID kelas tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    if (input.homeroom_teacher_id) {
      await assertHomeroomTeacherInTenant(tx, context.tenantId, input.homeroom_teacher_id);
    }

    const patch: Partial<typeof classrooms.$inferInsert> = {
      updated_at: new Date(),
    };
    if (input.name !== undefined) patch.name = input.name;
    if (input.grade_level !== undefined) patch.grade_level = input.grade_level;
    if (input.phase !== undefined) patch.phase = input.phase;
    if (input.homeroom_teacher_id !== undefined) {
      patch.homeroom_teacher_id = input.homeroom_teacher_id;
    }

    let updated;
    try {
      const [row] = await tx
        .update(classrooms)
        .set(patch)
        .where(and(eq(classrooms.id, classroomId), eq(classrooms.tenant_id, context.tenantId)))
        .returning({
          id: classrooms.id,
          academic_year_id: classrooms.academic_year_id,
          name: classrooms.name,
          grade_level: classrooms.grade_level,
          phase: classrooms.phase,
          homeroom_teacher_id: classrooms.homeroom_teacher_id,
          created_at: classrooms.created_at,
          updated_at: classrooms.updated_at,
        });
      updated = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Nama kelas sudah terdaftar pada tahun ajaran ini.",
          409
        );
      }
      throw error;
    }

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CLASSROOM_UPDATED",
      targetEntity: "classrooms",
      targetId: classroomId,
    });

    return { classroom: updated };
  });
}

export async function deleteClassroom(context: VerifiedStaffContext, classroomId: string) {
  if (!isValidUuid(classroomId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID kelas tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const [deleted] = await tx
      .delete(classrooms)
      .where(and(eq(classrooms.id, classroomId), eq(classrooms.tenant_id, context.tenantId)))
      .returning({ id: classrooms.id, name: classrooms.name });

    if (!deleted) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "CLASSROOM_DELETED",
      targetEntity: "classrooms",
      targetId: classroomId,
      metadata: { name: deleted.name },
    });

    return { deleted_id: deleted.id };
  });
}

export async function listSubjects(context: VerifiedStaffContext) {
  return withTenantContext(context.tenantId, async (tx) => {
    const rows = await tx
      .select({
        id: subjects.id,
        code: subjects.code,
        name: subjects.name,
        default_kktp: subjects.default_kktp,
        created_at: subjects.created_at,
        updated_at: subjects.updated_at,
      })
      .from(subjects)
      .where(eq(subjects.tenant_id, context.tenantId))
      .orderBy(asc(subjects.name));

    return { subjects: rows };
  });
}

export async function createSubject(context: VerifiedStaffContext, input: CreateSubjectInput) {
  return withTenantContext(context.tenantId, async (tx) => {
    const subjectId = generateUuidV7();
    let created;
    try {
      const [row] = await tx
        .insert(subjects)
        .values({
          id: subjectId,
          tenant_id: context.tenantId,
          code: input.code,
          name: input.name,
          default_kktp: input.default_kktp.toFixed(2),
        })
        .returning({
          id: subjects.id,
          code: subjects.code,
          name: subjects.name,
          default_kktp: subjects.default_kktp,
          created_at: subjects.created_at,
          updated_at: subjects.updated_at,
        });
      created = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Mata pelajaran dengan nama tersebut sudah terdaftar.",
          409
        );
      }
      throw error;
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "SUBJECT_CREATED",
      targetEntity: "subjects",
      targetId: subjectId,
      metadata: { code: input.code, name: input.name },
    });

    return { subject: created };
  });
}

export async function updateSubject(
  context: VerifiedStaffContext,
  subjectId: string,
  input: UpdateSubjectInput
) {
  if (!isValidUuid(subjectId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID mata pelajaran tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const patch: Partial<typeof subjects.$inferInsert> = {
      updated_at: new Date(),
    };
    if (input.code !== undefined) patch.code = input.code;
    if (input.name !== undefined) patch.name = input.name;
    if (input.default_kktp !== undefined) patch.default_kktp = input.default_kktp.toFixed(2);

    let updated;
    try {
      const [row] = await tx
        .update(subjects)
        .set(patch)
        .where(and(eq(subjects.id, subjectId), eq(subjects.tenant_id, context.tenantId)))
        .returning({
          id: subjects.id,
          code: subjects.code,
          name: subjects.name,
          default_kktp: subjects.default_kktp,
          created_at: subjects.created_at,
          updated_at: subjects.updated_at,
        });
      updated = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Mata pelajaran dengan nama tersebut sudah terdaftar.",
          409
        );
      }
      throw error;
    }

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "SUBJECT_UPDATED",
      targetEntity: "subjects",
      targetId: subjectId,
    });

    return { subject: updated };
  });
}

export async function deleteSubject(context: VerifiedStaffContext, subjectId: string) {
  if (!isValidUuid(subjectId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID mata pelajaran tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const [deleted] = await tx
      .delete(subjects)
      .where(and(eq(subjects.id, subjectId), eq(subjects.tenant_id, context.tenantId)))
      .returning({ id: subjects.id, name: subjects.name });

    if (!deleted) {
      throw new IdentityTenantError("NOT_FOUND", "Mata pelajaran tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "SUBJECT_DELETED",
      targetEntity: "subjects",
      targetId: subjectId,
      metadata: { name: deleted.name },
    });

    return { deleted_id: deleted.id };
  });
}

export async function listStudents(context: VerifiedStaffContext, query: ListStudentsQueryInput) {
  return withTenantContext(context.tenantId, async (tx) => {
    const conditions = [eq(students.tenant_id, context.tenantId)];

    if (query.classroom_id) {
      conditions.push(eq(students.classroom_id, query.classroom_id));
    }
    if (query.is_active !== undefined) {
      conditions.push(eq(students.is_active, query.is_active));
    }
    if (query.search && query.search.length > 0) {
      const pattern = `%${escapeLikePattern(query.search)}%`;
      const searchCond = or(
        ilike(students.full_name, pattern),
        ilike(students.student_number, pattern)
      );
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const rows = await tx
      .select({
        id: students.id,
        classroom_id: students.classroom_id,
        classroom_name: classrooms.name,
        grade_level: classrooms.grade_level,
        phase: classrooms.phase,
        full_name: students.full_name,
        student_number: students.student_number,
        gender: students.gender,
        is_active: students.is_active,
        created_at: students.created_at,
        updated_at: students.updated_at,
      })
      .from(students)
      .innerJoin(classrooms, eq(classrooms.id, students.classroom_id))
      .where(and(...conditions))
      .orderBy(asc(classrooms.name), asc(students.full_name));

    return { students: rows };
  });
}

export async function createStudent(context: VerifiedStaffContext, input: CreateStudentInput) {
  return withTenantContext(context.tenantId, async (tx) => {
    const [classroomRow] = await tx
      .select({ id: classrooms.id, name: classrooms.name })
      .from(classrooms)
      .where(and(eq(classrooms.id, input.classroom_id), eq(classrooms.tenant_id, context.tenantId)))
      .limit(1);

    if (!classroomRow) {
      throw new IdentityTenantError("NOT_FOUND", "Kelas tujuan tidak ditemukan.", 404);
    }

    const studentId = generateUuidV7();
    let created;
    try {
      const [row] = await tx
        .insert(students)
        .values({
          id: studentId,
          tenant_id: context.tenantId,
          classroom_id: input.classroom_id,
          full_name: input.full_name,
          student_number: input.student_number,
          gender: input.gender,
          is_active: input.is_active,
        })
        .returning({
          id: students.id,
          classroom_id: students.classroom_id,
          full_name: students.full_name,
          student_number: students.student_number,
          gender: students.gender,
          is_active: students.is_active,
          created_at: students.created_at,
          updated_at: students.updated_at,
        });
      created = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Nomor Induk / NIS siswa sudah terdaftar di sekolah ini.",
          409
        );
      }
      throw error;
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "STUDENT_CREATED",
      targetEntity: "students",
      targetId: studentId,
    });

    return {
      student: {
        ...created,
        classroom_name: classroomRow.name,
      },
    };
  });
}

export async function updateStudent(
  context: VerifiedStaffContext,
  studentId: string,
  input: UpdateStudentInput
) {
  if (!isValidUuid(studentId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID siswa tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    if (input.classroom_id !== undefined) {
      const [classroomRow] = await tx
        .select({ id: classrooms.id })
        .from(classrooms)
        .where(
          and(eq(classrooms.id, input.classroom_id), eq(classrooms.tenant_id, context.tenantId))
        )
        .limit(1);
      if (!classroomRow) {
        throw new IdentityTenantError("NOT_FOUND", "Kelas tujuan tidak ditemukan.", 404);
      }
    }

    const patch: Partial<typeof students.$inferInsert> = {
      updated_at: new Date(),
    };
    if (input.classroom_id !== undefined) patch.classroom_id = input.classroom_id;
    if (input.full_name !== undefined) patch.full_name = input.full_name;
    if (input.student_number !== undefined) patch.student_number = input.student_number;
    if (input.gender !== undefined) patch.gender = input.gender;
    if (input.is_active !== undefined) patch.is_active = input.is_active;

    let updated;
    try {
      const [row] = await tx
        .update(students)
        .set(patch)
        .where(and(eq(students.id, studentId), eq(students.tenant_id, context.tenantId)))
        .returning({
          id: students.id,
          classroom_id: students.classroom_id,
          full_name: students.full_name,
          student_number: students.student_number,
          gender: students.gender,
          is_active: students.is_active,
          created_at: students.created_at,
          updated_at: students.updated_at,
        });
      updated = row;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Nomor Induk / NIS siswa sudah terdaftar di sekolah ini.",
          409
        );
      }
      throw error;
    }

    if (!updated) {
      throw new IdentityTenantError("NOT_FOUND", "Siswa tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "STUDENT_UPDATED",
      targetEntity: "students",
      targetId: studentId,
    });

    return { student: updated };
  });
}

export async function deleteStudent(context: VerifiedStaffContext, studentId: string) {
  if (!isValidUuid(studentId)) {
    throw new IdentityTenantError("VALIDATION_ERROR", "ID siswa tidak valid.", 400, [
      { field: "id", issue: "Format UUID tidak valid" },
    ]);
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const [deleted] = await tx
      .delete(students)
      .where(and(eq(students.id, studentId), eq(students.tenant_id, context.tenantId)))
      .returning({ id: students.id });

    if (!deleted) {
      throw new IdentityTenantError("NOT_FOUND", "Siswa tidak ditemukan.", 404);
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "STUDENT_DELETED",
      targetEntity: "students",
      targetId: studentId,
    });

    return { deleted_id: deleted.id };
  });
}

export interface PreviewValidStudentRow {
  row_number: number;
  full_name: string;
  classroom_name: string;
  classroom_id: string | null;
  classroom_exists: boolean;
  student_number: string | null;
  gender: StudentGender | null;
}

export interface PreviewInvalidStudentRow {
  row_number: number;
  full_name: string;
  classroom_name: string;
  student_number: string | null;
  gender_raw: string | null;
  reasons: string[];
}

export async function previewStudentImport(
  context: VerifiedStaffContext,
  file: { filename: string; mimeType: string; bytes: Uint8Array }
) {
  const validated = validateUploadedFile({
    filename: file.filename,
    mimeType: file.mimeType,
    bytes: file.bytes,
    allowedTypes: ["xlsx"],
    maxBytes: MAX_STUDENT_IMPORT_XLSX_BYTES,
  });

  const parsedRows = await parseStudentImportWorkbook(validated.bytes);

  const dbSnapshot = await withTenantContext(context.tenantId, async (tx) => {
    const [currentYear] = await tx
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    const existingClassrooms = currentYear
      ? await tx
          .select({ id: classrooms.id, name: classrooms.name })
          .from(classrooms)
          .where(
            and(
              eq(classrooms.tenant_id, context.tenantId),
              eq(classrooms.academic_year_id, currentYear.id)
            )
          )
      : [];

    const existingStudentRows = await tx
      .select({ student_number: students.student_number })
      .from(students)
      .where(
        and(eq(students.tenant_id, context.tenantId), sql`${students.student_number} IS NOT NULL`)
      );

    return {
      existingClassrooms,
      existingStudentRows,
    };
  });

  const classroomByLowerName = new Map<string, { id: string; name: string }>();
  for (const cls of dbSnapshot.existingClassrooms) {
    classroomByLowerName.set(cls.name.trim().toLowerCase(), cls);
  }

  const existingStudentNumbers = new Set<string>();
  for (const row of dbSnapshot.existingStudentRows) {
    if (row.student_number) {
      existingStudentNumbers.add(row.student_number.trim());
    }
  }

  const seenFileStudentNumbers = new Set<string>();
  const missingClassroomsMap = new Map<string, string>();
  const validRows: PreviewValidStudentRow[] = [];
  const invalidRows: PreviewInvalidStudentRow[] = [];

  for (const row of parsedRows) {
    const reasons: string[] = [];

    if (row.full_name.length < 2) {
      reasons.push("Nama Lengkap wajib diisi minimal 2 karakter.");
    } else if (row.full_name.length > 160) {
      reasons.push("Nama Lengkap maksimal 160 karakter.");
    }

    if (row.classroom_name.length === 0) {
      reasons.push("Kolom Kelas wajib diisi.");
    } else if (row.classroom_name.length > 64) {
      reasons.push("Nama Kelas maksimal 64 karakter.");
    }

    let normalizedGender: StudentGender | null = null;
    if (row.gender_raw !== null) {
      const upperGender = row.gender_raw.trim().toUpperCase();
      if (upperGender === "L" || upperGender === "P") {
        normalizedGender = upperGender;
      } else {
        reasons.push("Jenis Kelamin harus bernilai 'L' atau 'P' (atau kosongkan).");
      }
    }

    if (row.student_number !== null) {
      if (row.student_number.length > 64) {
        reasons.push("Nomor Induk / NIS maksimal 64 karakter.");
      } else if (seenFileStudentNumbers.has(row.student_number)) {
        reasons.push("Nomor Induk / NIS duplikat dengan baris lain dalam file.");
      } else {
        seenFileStudentNumbers.add(row.student_number);
        if (existingStudentNumbers.has(row.student_number)) {
          reasons.push("Nomor Induk / NIS sudah terdaftar di database sekolah.");
        }
      }
    }

    if (reasons.length > 0) {
      invalidRows.push({
        row_number: row.row_number,
        full_name: row.full_name,
        classroom_name: row.classroom_name,
        student_number: row.student_number,
        gender_raw: row.gender_raw,
        reasons,
      });
      continue;
    }

    const classroomKey = row.classroom_name.trim().toLowerCase();
    const matchedClassroom = classroomByLowerName.get(classroomKey) ?? null;
    if (!matchedClassroom && !missingClassroomsMap.has(classroomKey)) {
      missingClassroomsMap.set(classroomKey, row.classroom_name.trim());
    }

    validRows.push({
      row_number: row.row_number,
      full_name: row.full_name,
      classroom_name: matchedClassroom ? matchedClassroom.name : row.classroom_name.trim(),
      classroom_id: matchedClassroom ? matchedClassroom.id : null,
      classroom_exists: Boolean(matchedClassroom),
      student_number: row.student_number,
      gender: normalizedGender,
    });
  }

  return {
    total_rows: parsedRows.length,
    valid_count: validRows.length,
    invalid_count: invalidRows.length,
    missing_classrooms: Array.from(missingClassroomsMap.values()),
    valid_rows: validRows,
    invalid_rows: invalidRows,
  };
}

function inferClassroomGradeAndPhase(
  classroomName: string,
  tenantLevels: readonly TenantLevelOption[]
): { grade_level: string; phase: CurriculumPhase } {
  const upper = classroomName.toUpperCase();

  // Check Roman numerals longest-first to avoid matching I inside XII / VIII / VII
  if (/\bXII\b/.test(upper) || /\b12\b/.test(upper)) {
    return { grade_level: "12", phase: "F" };
  }
  if (/\bXI\b/.test(upper) || /\b11\b/.test(upper)) {
    return { grade_level: "11", phase: "F" };
  }
  if (/\bX\b/.test(upper) || /\b10\b/.test(upper)) {
    return { grade_level: "10", phase: "E" };
  }
  if (/\bIX\b/.test(upper) || /\b9\b/.test(upper)) {
    return { grade_level: "9", phase: "D" };
  }
  if (/\bVIII\b/.test(upper) || /\b8\b/.test(upper)) {
    return { grade_level: "8", phase: "D" };
  }
  if (/\bVII\b/.test(upper) || /\b7\b/.test(upper)) {
    return { grade_level: "7", phase: "D" };
  }
  if (/\bVI\b/.test(upper) || /\b6\b/.test(upper)) {
    return { grade_level: "6", phase: "C" };
  }
  if (/\bV\b/.test(upper) || /\b5\b/.test(upper)) {
    return { grade_level: "5", phase: "C" };
  }
  if (/\bIV\b/.test(upper) || /\b4\b/.test(upper)) {
    return { grade_level: "4", phase: "B" };
  }
  if (/\bIII\b/.test(upper) || /\b3\b/.test(upper)) {
    return { grade_level: "3", phase: "B" };
  }
  if (/\bII\b/.test(upper) || /\b2\b/.test(upper)) {
    return { grade_level: "2", phase: "A" };
  }
  if (/\bI\b/.test(upper) || /\b1\b/.test(upper)) {
    return { grade_level: "1", phase: "A" };
  }

  if (tenantLevels.includes("SMA") || tenantLevels.includes("SMK")) {
    return { grade_level: "10", phase: "E" };
  }
  if (tenantLevels.includes("SMP")) {
    return { grade_level: "7", phase: "D" };
  }
  return { grade_level: "1", phase: "A" };
}

export async function commitStudentImport(
  context: VerifiedStaffContext,
  input: CommitStudentImportInput
) {
  const seenNumbers = new Set<string>();
  for (const row of input.rows) {
    if (row.student_number) {
      if (seenNumbers.has(row.student_number)) {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          `Nomor Induk / NIS duplikat dalam payload impor: ${row.student_number}`,
          409
        );
      }
      seenNumbers.add(row.student_number);
    }
  }

  return withTenantContext(context.tenantId, async (tx) => {
    const lockedTenant = await lockTenantRow(tx, context.tenantId);

    const [currentYear] = await tx
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(and(eq(academicYears.tenant_id, context.tenantId), eq(academicYears.is_current, true)))
      .limit(1);

    if (!currentYear) {
      throw new IdentityTenantError(
        "NOT_FOUND",
        "Tahun ajaran aktif belum dikonfigurasi untuk sekolah ini.",
        404
      );
    }

    const existingClassrooms = await tx
      .select({
        id: classrooms.id,
        name: classrooms.name,
      })
      .from(classrooms)
      .where(
        and(
          eq(classrooms.tenant_id, context.tenantId),
          eq(classrooms.academic_year_id, currentYear.id)
        )
      );

    const classroomIdByLowerName = new Map<string, string>();
    for (const cls of existingClassrooms) {
      classroomIdByLowerName.set(cls.name.trim().toLowerCase(), cls.id);
    }

    const missingClassroomNames = new Map<string, string>();
    for (const row of input.rows) {
      const key = row.classroom_name.trim().toLowerCase();
      if (!classroomIdByLowerName.has(key) && !missingClassroomNames.has(key)) {
        missingClassroomNames.set(key, row.classroom_name.trim());
      }
    }

    if (missingClassroomNames.size > 0 && !input.create_missing_classrooms) {
      throw new IdentityTenantError(
        "VALIDATION_ERROR",
        `Kelas belum terdaftar: ${Array.from(missingClassroomNames.values()).join(", ")}`,
        400,
        [{ field: "rows", issue: "Beberapa nama kelas belum terdaftar di tahun ajaran aktif." }]
      );
    }

    const createdClassrooms: {
      id: string;
      name: string;
      grade_level: string;
      phase: CurriculumPhase;
    }[] = [];

    if (missingClassroomNames.size > 0) {
      const classroomValues = Array.from(missingClassroomNames.entries()).map(
        ([key, displayName]) => {
          const inferred = inferClassroomGradeAndPhase(displayName, lockedTenant.levels);
          const classroomId = generateUuidV7();
          classroomIdByLowerName.set(key, classroomId);
          return {
            id: classroomId,
            tenant_id: context.tenantId,
            academic_year_id: currentYear.id,
            name: displayName,
            grade_level: inferred.grade_level,
            phase: inferred.phase,
          };
        }
      );

      const insertedClassrooms = await tx.insert(classrooms).values(classroomValues).returning({
        id: classrooms.id,
        name: classrooms.name,
        grade_level: classrooms.grade_level,
        phase: classrooms.phase,
      });
      createdClassrooms.push(...insertedClassrooms);
    }

    const studentValues = input.rows.map((row) => {
      const classroomId = classroomIdByLowerName.get(row.classroom_name.trim().toLowerCase());
      if (!classroomId) {
        throw new IdentityTenantError("INTERNAL_ERROR", "Gagal memetakan kelas siswa.", 500);
      }
      return {
        id: generateUuidV7(),
        tenant_id: context.tenantId,
        classroom_id: classroomId,
        full_name: row.full_name,
        student_number: row.student_number ?? null,
        gender: row.gender ?? null,
        is_active: true,
      };
    });

    let insertedCount = 0;
    try {
      const inserted = await tx
        .insert(students)
        .values(studentValues)
        .returning({ id: students.id });
      insertedCount = inserted.length;
    } catch (error) {
      if (extractPgErrorCode(error) === "23505") {
        throw new IdentityTenantError(
          "DUPLICATE_CONFLICT",
          "Terdapat Nomor Induk / NIS yang sudah terdaftar di sekolah ini.",
          409
        );
      }
      throw error;
    }

    await recordAuditLog(tx, {
      tenantId: context.tenantId,
      actorUserId: context.userId,
      action: "STUDENTS_IMPORTED",
      targetEntity: "students",
      metadata: {
        inserted_students: insertedCount,
        created_classrooms: createdClassrooms.length,
      },
    });

    return {
      inserted_students: insertedCount,
      created_classrooms: createdClassrooms,
    };
  });
}
