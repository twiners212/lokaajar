import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import type { LokaAjarDbExecutor } from "../index";
import { generateUuidV7 } from "../../lib/uuid";
import {
  PERMENDIKDASMEN_13_2025_CP_SEED,
  SYSTEM_SUBSCRIPTION_PLANS,
} from "./cp-permendikdasmen-13-2025";

export interface SystemSeedSummary {
  schema: string;
  plansSeeded: number;
  cpReferencesSeeded: number;
}

function loadEnvLocalIfPresent(): void {
  const envLocalPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envLocalPath)) {
    return;
  }

  const content = fs.readFileSync(envLocalPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    if (process.env[key] !== undefined && process.env[key] !== "") {
      continue;
    }
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

/**
 * Idempotent System Seed (OPS-004):
 * Populates ONLY global read-only reference tables (`subscription_plans` and
 * `curriculum_cp_references` for Permendikdasmen No. 13/2025 + 8 Dimensi Profil Lulusan).
 * Contains ZERO demo tenants, staff accounts, or student fixtures.
 */
export async function seedSystemData(executor?: LokaAjarDbExecutor): Promise<SystemSeedSummary> {
  const [
    { createMigrationDb },
    { curriculumCpReferences, subscriptionPlans },
    { getDbSchemaName },
  ] = await Promise.all([import("../index"), import("../schema"), import("../schema/schema-base")]);

  const schema = getDbSchemaName();

  const runSeed = async (db: LokaAjarDbExecutor): Promise<SystemSeedSummary> => {
    return db.transaction(async (tx) => {
      for (const plan of SYSTEM_SUBSCRIPTION_PLANS) {
        await tx
          .insert(subscriptionPlans)
          .values({
            id: generateUuidV7(),
            code: plan.code,
            name: plan.name,
            price_monthly_idr: plan.price_monthly_idr,
            price_yearly_idr: plan.price_yearly_idr,
            max_teachers: plan.max_teachers,
            monthly_ai_units: plan.monthly_ai_units,
            max_concurrent_exam: plan.max_concurrent_exam,
            is_active: plan.is_active,
          })
          .onConflictDoUpdate({
            target: subscriptionPlans.code,
            set: {
              name: plan.name,
              price_monthly_idr: plan.price_monthly_idr,
              price_yearly_idr: plan.price_yearly_idr,
              max_teachers: plan.max_teachers,
              monthly_ai_units: plan.monthly_ai_units,
              max_concurrent_exam: plan.max_concurrent_exam,
              is_active: plan.is_active,
              updated_at: sql`now()`,
            },
          });
      }

      for (const cp of PERMENDIKDASMEN_13_2025_CP_SEED) {
        await tx
          .insert(curriculumCpReferences)
          .values({
            id: generateUuidV7(),
            regulation_code: cp.regulation_code,
            education_level: cp.education_level,
            phase: cp.phase,
            subject_name: cp.subject_name,
            element_name: cp.element_name,
            cp_text: cp.cp_text,
            graduate_dimensions: cp.graduate_dimensions,
            version: cp.version,
          })
          .onConflictDoUpdate({
            target: [
              curriculumCpReferences.regulation_code,
              curriculumCpReferences.education_level,
              curriculumCpReferences.phase,
              curriculumCpReferences.subject_name,
              curriculumCpReferences.element_name,
              curriculumCpReferences.version,
            ],
            set: {
              cp_text: cp.cp_text,
              graduate_dimensions: cp.graduate_dimensions,
              updated_at: sql`now()`,
            },
          });
      }

      return {
        schema,
        plansSeeded: SYSTEM_SUBSCRIPTION_PLANS.length,
        cpReferencesSeeded: PERMENDIKDASMEN_13_2025_CP_SEED.length,
      };
    });
  };

  if (executor) {
    return runSeed(executor);
  }

  const migrationUrl = process.env.DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    throw new Error("DATABASE_MIGRATION_URL is required to run system seed.");
  }

  const handle = createMigrationDb(migrationUrl);
  try {
    return await runSeed(handle.db);
  } finally {
    await handle.close();
  }
}

function isExecutedAsCli(): boolean {
  const argvPath = process.argv[1];
  if (!argvPath) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(argvPath)).href;
}

if (isExecutedAsCli()) {
  loadEnvLocalIfPresent();
  const targetSchema = (process.env.DB_SCHEMA || "lokaajar_dev").trim();
  const allowProduction =
    process.argv.includes("--allow-production") || process.env.ALLOW_PROD_SEED === "true";

  if (targetSchema === "lokaajar" && !allowProduction) {
    console.error(
      '[db:seed:system] ERROR: Refusing to seed production "lokaajar" without explicit --allow-production.'
    );
    process.exit(1);
  }

  seedSystemData()
    .then((summary) => {
      console.log(
        `[db:seed:system] PASS (${summary.schema}): plans=${summary.plansSeeded}, cp_references=${summary.cpReferencesSeeded}`
      );
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : "System seed failed";
      console.error(`[db:seed:system] ERROR: ${message}`);
      process.exit(1);
    });
}
