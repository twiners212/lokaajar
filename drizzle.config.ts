import { defineConfig } from "drizzle-kit";

const FORBIDDEN_SCHEMAS = new Set(["public", "auth"]);
const dbSchema = process.env.DB_SCHEMA?.trim() || "lokaajar_dev";

if (FORBIDDEN_SCHEMAS.has(dbSchema.toLowerCase())) {
  throw new Error(
    `Forbidden DB_SCHEMA "${dbSchema}" in drizzle.config.ts. Must not use "public" or "auth".`
  );
}

export default defineConfig({
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_MIGRATION_URL || "",
  },
  schemaFilter: [dbSchema],
  migrations: {
    table: "__drizzle_migrations",
    schema: dbSchema,
  },
  strict: true,
  verbose: true,
});
