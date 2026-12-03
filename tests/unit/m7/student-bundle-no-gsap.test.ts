import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RESTRICTED_ROOTS = [
  "src/app/(student)",
  "src/components/student",
  "src/components/staff",
] as const;

const GSAP_STATIC_IMPORT_RE =
  /\b(?:import|export)\s+(?:type\s+)?[^;"'`]+?\bfrom\s+["'`](?:gsap(?:\/[^"'`]*)?|@\/lib\/gsap)["'`]/g;
const GSAP_SIDE_EFFECT_IMPORT_RE = /\bimport\s*["'`](?:gsap(?:\/[^"'`]*)?|@\/lib\/gsap)["'`]/g;
const GSAP_DYNAMIC_IMPORT_RE =
  /\bimport\s*\(\s*["'`](?:gsap(?:\/[^"'`]*)?|@\/lib\/gsap)["'`]\s*\)/g;
const GSAP_REQUIRE_RE = /\brequire\s*\(\s*["'`](?:gsap(?:\/[^"'`]*)?|@\/lib\/gsap)["'`]\s*\)/g;

function collectTypeScriptFiles(dirAbsolutePath: string): string[] {
  if (!fs.existsSync(dirAbsolutePath)) {
    throw new Error(`Expected directory to exist for NFR-001 GSAP guard: ${dirAbsolutePath}`);
  }

  const collected: string[] = [];
  const entries = fs.readdirSync(dirAbsolutePath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirAbsolutePath, entry.name);
    if (entry.isDirectory()) {
      collected.push(...collectTypeScriptFiles(fullPath));
    } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
      collected.push(fullPath);
    }
  }
  return collected;
}

function findForbiddenGsapImports(source: string): string[] {
  const matches: string[] = [];
  for (const pattern of [
    GSAP_STATIC_IMPORT_RE,
    GSAP_SIDE_EFFECT_IMPORT_RE,
    GSAP_DYNAMIC_IMPORT_RE,
    GSAP_REQUIRE_RE,
  ]) {
    pattern.lastIndex = 0;
    const found = source.match(pattern);
    if (found) {
      matches.push(...found);
    }
  }
  return matches;
}

describe("M7 NFR-001 Bundle Isolation — Zero GSAP in (student) & (staff)", () => {
  it("detects static, side-effect, dynamic import(), and require() of gsap or @/lib/gsap", () => {
    expect(findForbiddenGsapImports('import gsap from "gsap";')).toEqual([
      'import gsap from "gsap"',
    ]);
    expect(findForbiddenGsapImports("import { ScrollTrigger } from 'gsap/ScrollTrigger';")).toEqual(
      ["import { ScrollTrigger } from 'gsap/ScrollTrigger'"]
    );
    expect(findForbiddenGsapImports('import { useEditorialGsap } from "@/lib/gsap";')).toEqual([
      'import { useEditorialGsap } from "@/lib/gsap"',
    ]);
    expect(findForbiddenGsapImports('import "@/lib/gsap";')).toEqual(['import "@/lib/gsap"']);
    expect(findForbiddenGsapImports('const mod = await import("gsap");')).toEqual([
      'import("gsap")',
    ]);
    expect(findForbiddenGsapImports('const g = require("@/lib/gsap");')).toEqual([
      'require("@/lib/gsap")',
    ]);
    expect(
      findForbiddenGsapImports('import * as React from "react";\n// Zero GSAP allowed here\n')
    ).toEqual([]);
  });

  for (const relativeRoot of RESTRICTED_ROOTS) {
    it(`contains zero gsap or @/lib/gsap imports across ${relativeRoot}`, () => {
      const rootDir = path.resolve(process.cwd(), relativeRoot);
      const files = collectTypeScriptFiles(rootDir);
      expect(files.length).toBeGreaterThan(0);

      const violations: Array<{ file: string; matches: string[] }> = [];
      for (const filePath of files) {
        const content = fs.readFileSync(filePath, "utf8");
        const matches = findForbiddenGsapImports(content);
        if (matches.length > 0) {
          violations.push({
            file: path.relative(process.cwd(), filePath).replaceAll("\\", "/"),
            matches,
          });
        }
      }

      expect(violations).toEqual([]);
    });
  }
});
