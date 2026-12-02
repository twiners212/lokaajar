import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface SqlViolation {
  rule: string;
  match: string;
  line: number;
  filePath?: string;
}

export interface SqlSafetyResult {
  safe: boolean;
  filePath?: string;
  violations: SqlViolation[];
}

interface SafetyRule {
  rule: string;
  pattern: RegExp;
  description: string;
}

const SAFETY_RULES: SafetyRule[] = [
  {
    rule: "FORBIDDEN_PUBLIC_SCHEMA",
    pattern: /(?<![a-z0-9_])"?public"?\s*\./gi,
    description: 'Reference to shared "public." schema is forbidden',
  },
  {
    rule: "FORBIDDEN_AUTH_SCHEMA",
    pattern: /(?<![a-z0-9_])"?auth"?\s*\./gi,
    description: 'Reference to shared "auth." schema is forbidden',
  },
  {
    rule: "FORBIDDEN_PUBLIC_SCHEMA",
    pattern:
      /\b(?:ON|IN|ALTER|CREATE|USAGE)\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?"?public"?(?![a-z0-9_])(?!\s*\.)/gi,
    description: 'Schema-level reference to shared "public" schema is forbidden',
  },
  {
    rule: "FORBIDDEN_AUTH_SCHEMA",
    pattern:
      /\b(?:ON|IN|ALTER|CREATE|USAGE)\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?"?auth"?(?![a-z0-9_])(?!\s*\.)/gi,
    description: 'Schema-level reference to shared "auth" schema is forbidden',
  },
  {
    rule: "FORBIDDEN_PUBLIC_SCHEMA",
    pattern:
      /\bSET\s+(?:LOCAL\s+|SESSION\s+)?search_path\s*(?:=|\bTO\b)\s*(?:(?:"?[a-z_][a-z0-9_$]*"?|\$[a-z_]+)\s*,\s*)*"?public"?(?![a-z0-9_])(?!\s*\.)/gi,
    description: 'Setting search_path to shared "public" schema is forbidden',
  },
  {
    rule: "FORBIDDEN_AUTH_SCHEMA",
    pattern:
      /\bSET\s+(?:LOCAL\s+|SESSION\s+)?search_path\s*(?:=|\bTO\b)\s*(?:(?:"?[a-z_][a-z0-9_$]*"?|\$[a-z_]+)\s*,\s*)*"?auth"?(?![a-z0-9_])(?!\s*\.)/gi,
    description: 'Setting search_path to shared "auth" schema is forbidden',
  },
  {
    rule: "FORBIDDEN_DROP_SCHEMA",
    pattern: /\bDROP\s+SCHEMA\b/gi,
    description: "DROP SCHEMA statements are forbidden",
  },
  {
    rule: "FORBIDDEN_TRUNCATE",
    pattern: /\bTRUNCATE\b/gi,
    description: "TRUNCATE statements are forbidden",
  },
  {
    rule: "FORBIDDEN_SUPABASE_RESET",
    pattern: /\bsupabase\s+db\s+reset\b/gi,
    description: "supabase db reset command is forbidden",
  },
];

/**
 * Strips `--` line comments and `/* ... * /` block comments while preserving
 * single-quoted SQL string literals and exact line numbers.
 */
export function stripSqlComments(sql: string): string {
  const chars: string[] = [];
  let i = 0;
  const len = sql.length;
  let inSingleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = sql[i] ?? "";
    const next = sql[i + 1] ?? "";

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        chars.push("\n");
      } else if (ch === "\r") {
        chars.push("\r");
      } else {
        chars.push(" ");
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        chars.push(" ", " ");
        i += 2;
      } else if (ch === "\n" || ch === "\r") {
        chars.push(ch);
        i += 1;
      } else {
        chars.push(" ");
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      chars.push(ch);
      if (ch === "'" && next === "'") {
        chars.push(next);
        i += 2;
      } else {
        if (ch === "'") {
          inSingleQuote = false;
        }
        i += 1;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      chars.push(" ", " ");
      i += 2;
      continue;
    }

    if (ch === "/" && next === "*") {
      inBlockComment = true;
      chars.push(" ", " ");
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
    }

    chars.push(ch);
    i += 1;
  }

  return chars.join("");
}

function getLineNumberAtOffset(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === "\n") {
      line += 1;
    }
  }
  return line;
}

/**
 * Pure validator inspecting SQL content for shared-Supabase coexistence violations.
 */
export function inspectSqlSafety(sqlContent: string, filePath?: string): SqlSafetyResult {
  const stripped = stripSqlComments(sqlContent);
  const violations: SqlViolation[] = [];

  for (const { rule, pattern } of SAFETY_RULES) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match: RegExpExecArray | null = regex.exec(stripped);
    while (match !== null) {
      violations.push({
        rule,
        match: match[0].trim(),
        line: getLineNumberAtOffset(stripped, match.index),
        ...(filePath ? { filePath } : {}),
      });
      match = regex.exec(stripped);
    }
  }

  violations.sort((a, b) => a.line - b.line);

  return {
    safe: violations.length === 0,
    ...(filePath ? { filePath } : {}),
    violations,
  };
}

function collectSqlFilesRecursively(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSqlFilesRecursively(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".sql")) {
      results.push(fullPath);
    }
  }

  return results.sort();
}

export function runMigrationSafetyGuard(targetPaths?: string[]): {
  filesChecked: number;
  results: SqlSafetyResult[];
  allSafe: boolean;
} {
  const cwd = process.cwd();
  const files =
    targetPaths && targetPaths.length > 0
      ? targetPaths.map((p) => path.resolve(cwd, p))
      : [
          ...collectSqlFilesRecursively(path.join(cwd, "src", "db", "migrations")),
          ...collectSqlFilesRecursively(path.join(cwd, "scripts")),
        ];

  const results: SqlSafetyResult[] = [];
  for (const file of files) {
    if (!fs.existsSync(file)) {
      results.push({
        safe: false,
        filePath: file,
        violations: [
          {
            rule: "FILE_NOT_FOUND",
            match: file,
            line: 0,
            filePath: file,
          },
        ],
      });
      continue;
    }

    const content = fs.readFileSync(file, "utf8");
    const relPath = path.relative(cwd, file).replace(/\\/g, "/");
    results.push(inspectSqlSafety(content, relPath));
  }

  return {
    filesChecked: results.length,
    results,
    allSafe: results.every((r) => r.safe),
  };
}

function isExecutedAsCli(): boolean {
  const argvPath = process.argv[1];
  if (!argvPath) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(argvPath)).href;
}

if (isExecutedAsCli()) {
  const args = process.argv.slice(2);
  const summary = runMigrationSafetyGuard(args);

  if (!summary.allSafe) {
    console.error("[db:guard] Migration safety guard FAILED:");
    for (const res of summary.results) {
      if (!res.safe) {
        for (const v of res.violations) {
          console.error(
            `  - ${v.filePath ?? "unknown"}:${v.line} [${v.rule}] matched "${v.match}"`
          );
        }
      }
    }
    process.exit(1);
  }

  console.log(
    `[db:guard] PASS: Checked ${summary.filesChecked} SQL file(s) with 0 shared-schema violations.`
  );
}
