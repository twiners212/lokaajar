# AGENTS.md — Operational Contract for AI Coding Agents (LokaAjar)

This file is the root instruction entry point for all AI coding agents (including Google Antigravity and `/swarm` workers) operating in the **LokaAjar** repository. Every agent MUST read this file and `docs/AGENT_RULES.md` before editing files, installing packages, or running commands.

## 1. Source of Truth Hierarchy
When resolving ambiguity or conflicts, follow this strict order of authority:
1. Explicit instructions from the project owner in the active session.
2. `docs/DECISIONS.md` (`APPROVED` `ADR-XXX` / `PDR-XXX` records).
3. `docs/SECURITY_PRIVACY.md` & `docs/DATABASE_SCHEMA.md` (multi-tenant RLS and shared-Supabase isolation are non-negotiable).
4. `docs/PRD.md`, `docs/DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`.
5. `docs/TESTING_STRATEGY.md`, `docs/CI_CD_DEPLOYMENT.md`, `docs/PRODUCTION_READINESS.md`, `docs/IMPLEMENTATION_PLAN.md`, and `docs/AGENT_RULES.md`.

Do NOT silently override any `APPROVED` decision. If a conflict arises, stop, summarize the impact, and ask the owner.

## 2. Inspect Before Act & Read-Only Mode
- Always read the relevant specification sections (`PRD.md`, `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, `SECURITY_PRIVACY.md`) and existing code before writing or modifying files. Never guess column names, routes, or utilities.
- Identify the active milestone (`M0`–`M7` in `docs/IMPLEMENTATION_PLAN.md`) and stay strictly inside its scope.
- When asked for a review, audit, plan, or bug analysis, stay strictly **read-only** (no file edits, migrations, installs, or commits).

## 3. Absolute Guardrails: Shared Supabase Coexistence (`NFR-004`, `SEC-002`)
This project shares a Supabase instance with other repositories. Violations are strictly prohibited:
- **NEVER touch `public` or `auth` schemas:** Do not create, alter, read, `TRUNCATE`, or drop any table, enum, function, or RLS policy in `public` or `auth`.
- **NEVER run global resets:** Forbidden commands include `supabase db reset`, `DROP SCHEMA public`, or instance-wide cleanup scripts.
- **Isolate everything in `DB_SCHEMA`:** Define all tables (including Better Auth and Drizzle migration history) via `pgSchema(process.env.DB_SCHEMA)` (`lokaajar` for prod, `lokaajar_dev` for dev, `lokaajar_test` for tests).
- **Separate test environments:** Run unit/integration/E2E tests only against local PostgreSQL (Docker) or `lokaajar_test` — never against production `lokaajar`.
- **Namespace Storage & Realtime:**
  - Storage: private bucket `lokaajar-files` with prefix `tenants/{tenant_id}/` and short-lived Signed URLs (`<= 120s`).
  - Realtime: channel prefix `lokaajar:game:{sessionId}` with automatic `unsubscribe()` on session end.
- **Least-privilege roles:** Runtime (`DATABASE_URL`) uses Supavisor pooling with `NOBYPASSRLS`; migrations use `DATABASE_MIGRATION_URL` only under controlled execution.

## 4. Security, Privacy & Data Integrity Rules
- **Fail-Closed Multi-Tenancy (`SEC-002`):** Derive `tenant_id` solely from verified server sessions (Better Auth or Exam Session JWT), never from client payloads. Wrap tenant queries with `SET LOCAL app.current_tenant_id` under `FORCE ROW LEVEL SECURITY`.
- **Zero Student PII to LLM (`SEC-005`):** `src/modules/ai-gateway/` must never read `students`, `exam_attempts`, `exam_answers`, or `gradebook_entries`. Enforce allowlist + PII scrubbing + atomic quota reservation/rollback in `ai_quota_ledger`.
- **Zero Answer-Key Leakage (`SEC-003`):** Student exam APIs must never return `answer_key_json`, `rubric_text`, or `is_correct` while an exam is active. Enforce UTC server-authoritative timers (`server_ends_at`) and `LATE_CUTOFF` grace windows.
- **Deterministic Backend Math:** CTT psychometrics ($P, D$, distractors, KR-20/Cronbach's Alpha, $N<15$ guardrail), Prota/Promes `total_jp`, objective grading, and game scoring must be 100% deterministic in backend code.
- **Input & Export Hardening (`SEC-004`):** Validate APIs with Zod `.strict()`, sanitize rich HTML (anti-XSS), check file upload magic bytes, and escape leading `=`, `+`, `-`, `@` in `.xlsx` exports (anti-Excel Formula Injection).
- **Zero Secrets / PII in Logs (`SEC-007`):** Never hardcode credentials or log tokens, cookies, passwords, PINs, emails, or student names/NIS.

## 5. UI, Stitch Blueprints & Scope Discipline
- **Using `design/stitch-reference/`:** Treat `design/stitch-reference/*/code.html` strictly as **visual and structural blueprints**. Refactor them into modular React/Next.js + `shadcn/ui` + React Hook Form + Zod components in `src/components/` and `src/app/`. Never copy raw static HTML or inline scripts into production routes.
- **Design System (`docs/DESIGN.md` & `design/stitch-reference/lokaajar_design_system.md`):** Follow *Editorial Academic Clarity* (`#FAF9F6` Warm Paper, `#FFFFFF` Elevated, `#1E40AF` Deep Cobalt, `1px #DDE2EC` hairline borders, `Plus Jakarta Sans` + `tabular-nums`, WCAG 2.1 AA in Light & Dark Mode). Strictly NO dark-green vertical sidebar, NO floating yellow CTA bar, NO floating WhatsApp button, NO decorative gradients, and NO heavy shadows.
- **Strict Phase 1 MVP Scope (`PRD.md` §5):** Do NOT implement Phase 2/3 features during `M0`–`M7` — specifically NO `PAUD/TK`, NO `TOEFL ITP`, NO AI Essay Grading, NO Voice Avatar ("Tanya AI di Kelas"), NO Video Hub / Jurnal 7 KAIH / TTS "Bacakan", and NO games beyond the 3 official modes (`Kuis Serentak`, `Tarik Tambang Tim`, `Tantangan Kelas`; never use the name *"Jelajah Ilmu"*).
  - *Known Stitch blueprint fix:* Remove `"PAUD / TK"` from the Paket Hemat subtitle and Jenjang dropdown when converting `design/stitch-reference/lokaajar_landing_page/code.html` to `src/app/(public)/`.

## 6. Explicit Authorization Gates (Stop & Ask First)
Always pause and request explicit owner approval before:
- Running migrations, RLS changes, or data cleanup on production Supabase (`lokaajar`).
- Destructive operations (`DROP`, bulk deletes, storage bucket deletion, DB rollbacks).
- `git push`, opening/merging PRs to `main`, SemVer tagging, or triggering production Vercel deploys.
- Adding major NPM dependencies outside the `APPROVED` stack or enabling live paid LLM/billing keys.

## 7. Git, CI & Verification Honesty
- Never commit or push directly to `main`. Work on short-lived branches (`feat/*`, `fix/*`, `chore/*`, `docs/*`) using Conventional Commits, open a PR, and verify all CI quality gates (including Gitleaks and production `next build`) pass before squash-merging.
- **No Stubs / No Fake Passes:** Never leave `TODO` stubs in production paths, never suppress errors (`@ts-ignore`, blanket `eslint-disable`, `.skip()`), and never claim `typecheck`, `lint`, `test`, or `build` passed unless actually executed on the latest diff.

## 8. Mandatory Handoff Report
End every completed task or milestone with the structured report required by `docs/AGENT_RULES.md` §7:

```text
### Ringkasan Eksekusi & Handoff
- **Milestone / Referensi ID:** [e.g., M0 — Foundation, DB Schema Isolation & CI]
- **Perubahan yang Dilakukan:** [Concrete summary of implemented changes]
- **Berkas yang Dibuat / Diubah:** [Actual file paths]
- **Perintah Verifikasi & Hasil Aktual:**
  - `pnpm typecheck` -> [PASS / FAIL]
  - `pnpm lint` -> [PASS / FAIL]
  - `pnpm test` -> [PASS / FAIL + count]
  - `pnpm build` -> [PASS / FAIL / Not run (reason)]
- **Status Keamanan & Koeksistensi Supabase:** [Confirm 0 touches to `public`/`auth`, RLS active, 0 secrets leaked]
- **Risiko Tersisa / Tindakan Menunggu Otorisasi:** [e.g., awaiting approval for PR / migration]
```
