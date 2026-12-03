# LokaAjar

**Multi-tenant K-12 EdTech SaaS (Indonesian Schools & Tutoring Centers) — Offline-Resilient Mobile CBT, Deterministic CTT Item Analysis, Connected Permendikdasmen 13/2025 Curriculum Administration, and Real-Time Classroom Games.**

> [!NOTE]
> **Live Deployment:** [https://lokaajar.vercel.app](https://lokaajar.vercel.app) (Vercel Production, connected to the isolated `lokaajar` schema on Supabase).
> This Phase 1 MVP (`M0`–`M7` + infrastructure hardening) enforces credentials-only school registration (`/daftar`) and uses portfolio checkout simulation (`PAYMENT_MODE=demo_simulation`, `ALLOW_PORTFOLIO_DEMO_BILLING=true`). Live AI draft generation and Resend transactional emails are inactive until real provider API keys are configured in Vercel. All 8 GitHub Actions CI gates (Gitleaks, lint/format, typecheck, unit, integration/RLS, Playwright E2E/WCAG, and Next.js build) pass against `lokaajar_test`; live `k6` 500-VU execution and `pg_dump`/`pg_restore` drills remain pending external staging tooling (see [`docs/LAUNCH_READINESS_REPORT.md`](docs/LAUNCH_READINESS_REPORT.md)).

---

## Live Demo & UI Preview

|                         Desktop Landing (`/`)                          |                                Desktop Staff Auth (`/masuk`)                                 |
| :--------------------------------------------------------------------: | :------------------------------------------------------------------------------------------: |
| ![LokaAjar desktop landing page](docs/screenshots/desktop-landing.png) | ![LokaAjar staff sign-in and school registration](docs/screenshots/desktop-staff-signin.png) |

|                                      Mobile Landing (`/` — `375×812`)                                       |                                   Mobile Student Exam Gate (`/masuk-ujian` — `375×812`)                                    |
| :---------------------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/screenshots/mobile-landing.png" width="220" alt="LokaAjar responsive mobile landing page" /> | <img src="docs/screenshots/mobile-student-exam-entry.png" width="220" alt="Mobile zero-install student exam entry gate" /> |

- **Production URL:** [https://lokaajar.vercel.app](https://lokaajar.vercel.app) (with dynamic `1200×630` `next/og` social card at `/opengraph-image`)
- **Student Access:** Session code + PIN (`/masuk-ujian`), `IndexedDB` auto-save & 3-strike lock (zero GSAP in `(student)`).
- **Staff Onboarding:** 1-email multi-role account (`Admin`, `Guru`, `Pengawas`) via `/daftar` with mobile drawer (`<lg`), `SCR-04` split-view panel toggle, stacked action cards, and sticky-column matrix grids.
- **Demo Billing:** Simulated school checkout enabled (`ALLOW_PORTFOLIO_DEMO_BILLING=true`).

---

## Key Problems Solved & Implemented Capabilities

1. **Zero-Install Mobile CBT with Offline Auto-Save & 3-Strike Focus Lock**
   - Students enter exams via session code/QR + PIN with scoped `HttpOnly` exam JWTs and single-device binding—no permanent student accounts or APK installation required.
   - Answers queue locally in `IndexedDB` (`Dexie.js`) and flush via idempotent batched sync (`client_seq`), backed by server-authoritative UTC timers (`server_ends_at`), grace cutoffs, and proctor unlock controls.
2. **Deterministic Psychometric Item Analysis (CTT) & e-Rapor Gradebook**
   - Server-side Classical Test Theory metrics (difficulty index $P$, discrimination index $D$, distractor analysis, KR-20 / Cronbach's Alpha with an $N < 15$ sample-size guardrail) calculated without AI calls or AI credit usage.
   - Automatic KKTP remedial/enrichment lists and formula-injection-safe `.xlsx` / `.pdf` exports aligned with Indonesian e-Rapor workflows.
3. **Permendikdasmen No. 13/2025 Curriculum Pipeline & Bank Soal**
   - Linked document generation (`Prota` → `Promes` → `ATP` → `RPM/Modul Ajar` → `LKPD`) with deterministic JP totals, CP reference seeding, question-bank import (`.docx`/`.xlsx`) with XSS sanitization, and `.docx`/`.pdf` exports.
   - Provider-agnostic AI Gateway (`ai` SDK) enforces allowlists, PII scrubbing (never reads student/exam/gradebook tables), and atomic quota reservation/rollback (`ai_quota_ledger`).
4. **Live Classroom Games (Decoupled from Exam Traffic)**
   - Three official Phase 1 modes (**Kuis Serentak**, **Tarik Tambang Tim**, **Tantangan Kelas**) powered by Supabase Realtime (`lokaajar:game:{sessionId}`), decoupled from HTTP-based CBT traffic.
5. **Multi-Tenant Isolation, Privacy & Shared-Supabase Coexistence**
   - PostgreSQL schema isolation via `pgSchema(DB_SCHEMA)` (`lokaajar`, `lokaajar_dev`, `lokaajar_test`) with zero writes or reads to `public` or `auth`.
   - `ENABLE` + `FORCE ROW LEVEL SECURITY` across tenant-scoped tables, `NOBYPASSRLS` runtime role, transaction-scoped `SET LOCAL app.current_tenant_id`, School DPA PDF generation, and 7-day Right-to-Erasure tenant deletion cron.

---

## Technology Stack

| Layer                       | Technologies                                                                                                                                                                    |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Frontend & UI**           | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS v4, TanStack Query, React Hook Form, Zod, Dexie.js (`IndexedDB`), `lucide-react`, GSAP (`(public)`/`(auth)` only) |
| **Backend & Data**          | Modular Monolith (`src/modules/*`), PostgreSQL, Drizzle ORM, `postgres`, Better Auth, Supabase Storage & Realtime (`@supabase/supabase-js`)                                     |
| **AI & Document I/O**       | Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/google`), `docx`, `exceljs`, `mammoth`, `pdfmake`, `sanitize-html`                                                           |
| **Quality & Observability** | Vitest, Playwright + `@axe-core/playwright`, ESLint, Prettier, Husky, Sentry (`@sentry/nextjs`), k6 load script                                                                 |

---

## Architecture & Repository Layout

LokaAjar follows a **Modular Monolith** on Next.js App Router, strictly isolating lightweight student exam/game bundles (`(student)`) from heavy staff authoring/export dependencies (`(staff)`). For detailed system diagrams, module contracts, and security boundaries, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md), and [`docs/SECURITY_PRIVACY.md`](docs/SECURITY_PRIVACY.md).

```text
.
├── .github/workflows/ci.yml   # 8 CI quality gates (Gitleaks, lint/format, typecheck, audit, db:guard+unit/int, E2E, build)
├── scripts/                   # Migration safety guard, Drizzle runner, Supabase schema bootstrap, backup/restore drill
├── src/
│   ├── app/
│   │   ├── (public)/          # Landing page, Terms of Service, Privacy Policy
│   │   ├── (auth)/            # Staff sign-in / onboarding (Better Auth)
│   │   ├── (staff)/           # Staff 4-pillar workspace (mobile drawer, SCR-04 toggle, stacked cards, sticky matrix grids)
│   │   ├── (student)/         # Ultra-lightweight student entry, exam runner, and game controller (zero GSAP)
│   │   ├── opengraph-image.tsx # Dynamic 1200x630 Editorial Academic Clarity OG/Twitter card
│   │   └── api/               # Versioned REST API (/api/v1/*), Better Auth (/api/auth/*), cron & health probes
│   ├── components/            # Modular UI components grouped by surface (public, auth, staff, student, ui)
│   ├── db/                    # Isolated Drizzle schemas, SQL migrations, system & Permendikdasmen CP seeds
│   ├── lib/                   # Env validation, redacted JSON logger & Sentry adapter, rate limiter, Dexie store, gsap helper
│   └── modules/               # 11 domain modules (identity, curriculum, question-bank, exam, ctt, gradebook, games, billing, export, ai-gateway, privacy)
├── tests/                     # Unit (22 suites), integration (15 suites), Playwright E2E/WCAG (3 specs), and k6 500-VU script
└── docs/                      # Product, architecture, schema, API, security, testing, CI/CD, and launch readiness specs
```

---

## Prerequisites & Local Setup

### Prerequisites

- **Node.js** `>= 22.0.0` (CI runs Node 22)
- **pnpm** `>= 9.0.0`
- **PostgreSQL 16+** (local container or an isolated test/dev schema such as `lokaajar_test` / `lokaajar_dev` on a shared Supabase instance)

### Installation & Environment Configuration

1. Install dependencies:
   ```bash
   pnpm install --frozen-lockfile
   ```
2. Copy the environment template to `.env.local` and fill in your local/sandbox values (**never commit `.env.local` or real credentials**):

   ```bash
   cp .env.example .env.local
   ```

   Key environment groups documented in [`.env.example`](.env.example):
   - **App & Runtime Isolation:** `NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `DB_SCHEMA` (`lokaajar_dev` / `lokaajar_test`), `ENABLE_DEMO_SEED`
   - **Database Connections:** `DATABASE_URL` (runtime `NOBYPASSRLS` role), `DATABASE_MIGRATION_URL`, `DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS`
   - **Supabase Storage & Realtime:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `REALTIME_CHANNEL_PREFIX`
   - **Authentication:** `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `EXAM_JWT_SECRET`
   - **Optional Adapters & Ops:** `AI_PROVIDER` / `AI_MODEL` / `AI_API_KEY` / `AI_TIMEOUT_MS`, `PAYMENT_MODE` / `ALLOW_PORTFOLIO_DEMO_BILLING` / `PAYMENT_WEBHOOK_SECRET`, `RESEND_API_KEY`, `CRON_SECRET`, `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_RELEASE`

3. Guarded schema setup & system seeding (isolated schema only):
   ```bash
   pnpm db:guard          # Verify SQL migrations never touch public/auth schemas
   pnpm db:bootstrap      # Bootstrap isolated DB schema & NOBYPASSRLS role
   pnpm db:migrate        # Run guarded Drizzle migrations
   pnpm db:seed:system    # Seed baseline plans & Permendikdasmen 13/2025 CP references
   ```

---

## Common Commands

```bash
# Development & Production Build
pnpm dev               # Start Next.js development server
pnpm build             # Build production bundle
pnpm start             # Start production server

# Static Quality & Security Guards
pnpm lint              # ESLint across repository
pnpm format:check      # Prettier formatting check
pnpm typecheck         # TypeScript strict check (tsc --noEmit)
pnpm db:guard          # Migration SQL safety guard against public/auth mutations

# Testing
pnpm test:unit         # Run Vitest unit suite (tests/unit)
pnpm test:integration  # Run Vitest integration & RLS suite against test DB (tests/integration)
pnpm test:e2e          # Run Playwright mobile offline/lock, classroom game & WCAG audits
pnpm test:load         # Run k6 500-VU exam load script (requires local k6 binary)
```

---

## Documentation Index

| Document                                                             | Focus                                                                                           |
| :------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| [`docs/PRD.md`](docs/PRD.md)                                         | Product requirements (`FR-001`–`FR-017`, `NFR-001`–`NFR-008`) and Phase 1 MVP scope             |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)                       | System context, module boundaries, exam-game decoupling, and shared-Supabase topology           |
| [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md)                 | Multi-tenant tables, `FORCE ROW LEVEL SECURITY` policies, and append-only audit logs            |
| [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md)                     | Endpoint contracts, validation rules, error codes, and rate limits                              |
| [`docs/SECURITY_PRIVACY.md`](docs/SECURITY_PRIVACY.md)               | Threat mitigations (`SEC-001`–`SEC-007`), zero-PII AI scrubbing, and UU PDP compliance          |
| [`docs/TESTING_STRATEGY.md`](docs/TESTING_STRATEGY.md)               | Required test suites (`TEST-001`–`TEST-008`) and release verification criteria                  |
| [`docs/CI_CD_DEPLOYMENT.md`](docs/CI_CD_DEPLOYMENT.md)               | 8 CI quality gates, Vercel deployment configuration, and promotion rules                        |
| [`docs/LAUNCH_READINESS_REPORT.md`](docs/LAUNCH_READINESS_REPORT.md) | Current verification evidence, `PR-101`–`PR-110` readiness matrix, and pending production gates |

---

## License

Licensed under the MIT License. See [`LICENSE`](LICENSE) for details.
