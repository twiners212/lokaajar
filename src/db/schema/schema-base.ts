import { pgSchema } from "drizzle-orm/pg-core";

const FORBIDDEN_SCHEMAS = new Set(["public", "auth"]);
const VALID_SCHEMA_PATTERN = /^[a-z_][a-z0-9_]*$/;

/**
 * Returns the isolated PostgreSQL schema name for LokaAjar.
 * Rejects Supabase shared schemas ("public", "auth") immediately.
 */
export function getDbSchemaName(): string {
  const schemaName = process.env.DB_SCHEMA?.trim() || "lokaajar_dev";

  if (FORBIDDEN_SCHEMAS.has(schemaName.toLowerCase())) {
    throw new Error(
      `Forbidden DB_SCHEMA "${schemaName}". LokaAjar must never touch "public" or "auth" schemas.`
    );
  }

  if (!VALID_SCHEMA_PATTERN.test(schemaName)) {
    throw new Error(
      `Invalid DB_SCHEMA "${schemaName}". Must match lowercase snake_case PostgreSQL identifier.`
    );
  }

  return schemaName;
}

export const lokaajarSchema = pgSchema(getDbSchemaName());
