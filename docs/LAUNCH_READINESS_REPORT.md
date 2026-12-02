# LAUNCH_READINESS_REPORT.md — Laporan Kesiapan Peluncuran & Checklist Go-Live: LokaAjar

**Document Status:** `READY_FOR_OWNER_REVIEW`  
**Version:** 0.1.0  
**Date:** 2 Desember 2026  
**Product Name:** **LokaAjar** (Phase 1 MVP — Target Tag Rilis: `v1.0.0`)  
**Active Branch:** `feat/m7-hardening`  
**Reference Baselines:** `docs/PRODUCTION_READINESS.md`, `docs/CI_CD_DEPLOYMENT.md`, `docs/TESTING_STRATEGY.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SECURITY_PRIVACY.md`, `docs/DECISIONS.md`  
**Documentation Language:** Bahasa Indonesia (`APPROVED` — `PDR-005`)

---

## 1. Ringkasan Eksekutif Kesiapan MVP (`M0`–`M7`)

Seluruh implementasi fitur **LokaAjar Phase 1 MVP** (`M0`–`M6`) serta artefak pengerasan operasional, pengujian keamanan, audit aksesibilitas WCAG 2.1 AA, skrip uji beban `k6`, dan skrip latihan pemulihan logis (*backup & restore drill*) pada **`M7`** telah selesai dibangun dan diuji pada cabang kerja `feat/m7-hardening` terhadap skema uji terisolasi **`lokaajar_test`**.

Berdasarkan prinsip kejujuran verifikasi (`AGENT_RULES.md` §6.3 & `PRODUCTION_READINESS.md` §1), laporan ini membedakan secara tegas antara status **`Designed`**, **`Implemented`**, **`Tested`**, dan **`Verified in production`**:

* **Status Keseluruhan Saat Ini:** **Siap untuk Tinjauan Pemilik & Promosi Staging/CI** — **BELUM `Verified in production`**.
* **Alasan Belum `Verified in production`:**
  1. Repositori lokal belum memiliki remote GitHub aktif (`git remote -v` kosong), sehingga pipeline GitHub Actions (`.github/workflows/ci.yml`), pemindaian `gitleaks/gitleaks-action@v2`, serta aturan proteksi cabang `main` belum dieksekusi di remote.
  2. Biner lokal `gitleaks`, `k6`, dan utilitas klien PostgreSQL (`pg_dump`, `pg_restore`, `psql`) tidak terpasang di `PATH` mesin lokal Windows saat verifikasi `M7`, sehingga:
     * Skrip uji beban 500 VUs (`tests/load/exam-500vus.js`, `TEST-007`) baru berstatus **`Implemented`** (tervalidasi sintaks ES2022/ESLint/Prettier), belum dieksekusi live oleh `k6`.
     * Utilitas backup/restore (`scripts/db-backup-restore-drill.ts`) baru terverifikasi melalui mode `--dry-run` dan 12 *unit test* (`tests/unit/m7/backup-drill-unit.test.ts`), sedangkan eksekusi `pg_dump` → `pg_restore` nyata menunggu lingkungan CI/staging dengan paket `postgresql-client`.
  3. Infrastruktur produksi (`lokaajar` schema pada Supabase produksi, deployment Vercel produksi, domain kustom `lokaajar.id` dengan TLS, proyek Sentry aktif `SENTRY_DSN`, dan *external uptime monitor* pada `/api/health?probe=ready`) belum diprovisikan dan belum diuji langsung di lingkungan produksi.

---

## 2. Matriks Status Gerbang Peluncuran Tier 1 (`PR-101` – `PR-110`)

Sesuai `docs/PRODUCTION_READINESS.md` §6, tidak satu pun item diberi status `Verified in production` sebelum terbukti berjalan nyata pada lingkungan produksi `lokaajar`:

| ID | Persyaratan Tier 1 (`PRODUCTION_READINESS.md`) | Status Resmi | Bukti Teknis & Verifikasi Aktual | Kesenjangan / Tindakan Pra-Produksi yang Tersisa |
| :---: | :--- | :---: | :--- | :--- |
| **`PR-101`** | **8 CI Quality Gates & Proteksi `main` Aktif** | `Implemented` | Workflow 8 gate terdokumentasi di [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), konfigurasi [`.gitleaks.toml`](../.gitleaks.toml), hook [`.husky/pre-commit`](../.husky/pre-commit), dan [`scripts/migration-safety-guard.ts`](../scripts/migration-safety-guard.ts). Gate lokal 2, 3, 5, 6, 7, dan 8 (`lint`, `format:check`, `typecheck`, `db:guard`, unit, integrasi `lokaajar_test`, E2E Playwright, `next build`) teruji lulus. | <ul><li>`gitleaks` tidak terpasang lokal (hook `pre-commit` melewati scan lokal dan menyerahkan penegakan ke CI Gate 1).</li><li>`pnpm audit --audit-level=high` saat ini melaporkan 25 temuan (`2 critical` pada `tinypool`, `3 high` pada `postcss` dan `zod`, `20 moderate`) dan memakai `continue-on-error: true` di CI Gate 4 dengan mitigasi terdokumentasi (`drizzle-orm` telah ditingkatkan ke `0.45.4` untuk menutup `GHSA-gpj5-g38j-94v9`).</li><li>Remote GitHub, eksekusi PR di GitHub Actions, dan aturan proteksi branch `main` belum aktif.</li></ul> |
| **`PR-102`** | **Isolasi Skema `lokaajar` & `NOBYPASSRLS` pada Supabase Bersama** | `Tested` | [`src/db/schema/schema-base.ts`](../src/db/schema/schema-base.ts), [`src/db/tenant-context.ts`](../src/db/tenant-context.ts), 13 berkas migrasi SQL ([`src/db/migrations/`](../src/db/migrations/)), 33 tabel domain (27 tabel bertenant dengan `ENABLE` + `FORCE ROW LEVEL SECURITY`), [`scripts/supabase-bootstrap.sql`](../scripts/supabase-bootstrap.sql), [`scripts/run-supabase-bootstrap.ts`](../scripts/run-supabase-bootstrap.ts). Lulus `TEST-003` lintas M1/M3/M4/M6 (`test-003-rls-isolation.test.ts`, `test-003-m3-curriculum-shared-library.test.ts`, `test-003-m4-exam-rls-isolation.test.ts`, `test-003-m6-erasure-rls.test.ts`) pada `lokaajar_test`: `lokaajar_app` terbukti `rolsuper=false`, `rolbypassrls=false`, 0 hak pada `public`/`auth`, `__drizzle_migrations` terisolasi di skema target. | Eksekusi migrasi & verifikasi peran pada skema produksi **`lokaajar`** menunggu otorisasi pemilik saat *go-live* (catatan: [`scripts/supabase-bootstrap.sql`](../scripts/supabase-bootstrap.sql) menargetkan `lokaajar_dev` & `lokaajar_test` sehingga skrip bootstrap produksi khusus `lokaajar` harus ditinjau sebelum eksekusi produksi). |
| **`PR-103`** | **Ketahanan Ujian Offline (`IndexedDB`) & 3-Strike Anti-Cheat Mobile** | `Tested` | [`src/lib/student-exam-db.ts`](../src/lib/student-exam-db.ts) (Dexie `IndexedDB`), [`src/modules/exam-engine/`](../src/modules/exam-engine/), [`src/components/student/exam-runner.tsx`](../src/components/student/exam-runner.tsx), [`src/components/student/strike-lock-overlay.tsx`](../src/components/student/strike-lock-overlay.tsx). Lulus unit test [`tests/unit/m4/exam-engine-unit.test.ts`](../tests/unit/m4/exam-engine-unit.test.ts), integrasi [`tests/integration/test-004-m4-exam-flow.test.ts`](../tests/integration/test-004-m4-exam-flow.test.ts), dan E2E mobile Playwright (`375×812`) [`tests/e2e/test-004-exam-offline-lock.spec.ts`](../tests/e2e/test-004-exam-offline-lock.spec.ts) (offline sync, idempotensi `client_seq`, `LATE_CUTOFF`, 3-strike lock & buka kunci pengawas, 0 kebocoran `answer_key_json`/`is_correct`/`rubric_text`). | Uji coba lapangan pada perangkat fisik Android/iOS nyata di browser mobile (Chrome/Safari) dijadwalkan saat tahap pilot pasca-deploy produksi. |
| **`PR-104`** | **Privasi AI (*Zero Student PII*) & Kuota Atomik** | `Tested` | [`src/modules/ai-gateway/index.ts`](../src/modules/ai-gateway/index.ts) beserta `pii-scrubber.ts`, `quota-ledger.ts`, dan `schemas.ts` (tanpa akses baca ke `students`, `exam_attempts`, `exam_answers`, `gradebook_entries`). Lulus unit test [`tests/unit/m2/ai-gateway-unit.test.ts`](../tests/unit/m2/ai-gateway-unit.test.ts) dan integrasi [`tests/integration/test-006-ai-gateway-quota.test.ts`](../tests/integration/test-006-ai-gateway-quota.test.ts) (allowlist kurikulum, sensor PII, `-1` reservasi + `+1 ROLLBACK_FAILURE`, idempotensi `Idempotency-Key`, penolakan `422 TENANT_QUOTA_EXCEEDED`). | Pengujian memakai *Mock LLM Adapter* deterministik (`TESTING_STRATEGY.md` §1); aktivasi dan verifikasi kontrak tier API LLM komersial *no-training* (`AI_API_KEY` produksi) dilakukan saat konfigurasi env produksi. |
| **`PR-105`** | **Kebersihan Data Produksi & System Seed (`OPS-004`)** | `Tested` | [`src/db/seeds/system-seed.ts`](../src/db/seeds/system-seed.ts), [`src/db/seeds/cp-permendikdasmen-13-2025.ts`](../src/db/seeds/cp-permendikdasmen-13-2025.ts), serta penjaga Zod `ENABLE_DEMO_SEED=false` saat `NODE_ENV=production` di [`src/lib/env.ts`](../src/lib/env.ts). Lulus [`tests/integration/test-m7-hardening.test.ts`](../tests/integration/test-m7-hardening.test.ts) pada `lokaajar_test` dan skema bersih `lokaajar_ops004_*`: tepat `4` baris `subscription_plans`, `25` baris `curriculum_cp_references`, dan `0` baris dummy pada `tenants`, `auth_users`, `students`, `question_banks`, `curriculum_documents`. | Eksekusi `db:seed:system --allow-production` dan verifikasi kueri `0` baris dummy pada skema produksi **`lokaajar`** menunggu persetujuan pemilik. |
| **`PR-106`** | **Domain Kustom, TLS/HTTPS, Security Headers & Rate Limiting** | `Tested` *(aplikasi)* / `Designed` *(domain & TLS)* | Header keamanan di [`src/middleware.ts`](../src/middleware.ts) (`Strict-Transport-Security`, `Content-Security-Policy` dengan `frame-ancestors 'none'` & `object-src 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `x-request-id`) dan pembatasan laju di [`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts) (`429 RATE_LIMIT_EXCEEDED` + `Retry-After`) lulus [`tests/integration/test-m7-hardening.test.ts`](../tests/integration/test-m7-hardening.test.ts) serta `TEST-005`. | Domain kustom (`lokaajar.id`), DNS, sertifikat TLS 1.2/1.3, redirect `HTTP -> HTTPS` (`308`), serta *post-deploy smoke test* di Vercel produksi belum dijalankan. *(Catatan skala: rate limiter MVP bersifat per-instance memori; migrasi ke distributed store dicatat pada `PR-203`).* |
| **`PR-107`** | **Observabilitas Dasar (Sentry PII-Redacted, `/api/health`, Uptime & JSON Logs)** | `Tested` *(kode & probe lokal)* / `Implemented` *(Sentry)* / `Designed` *(uptime & live DSN)* | Logger JSON terstruktur [`src/lib/logger.ts`](../src/lib/logger.ts), redaksi Sentry `beforeSend` + `captureModuleError` di [`src/lib/sentry.ts`](../src/lib/sentry.ts) (terpasang di seluruh 9 boundary HTTP modul `src/modules/*/http.ts`), dan [`src/app/api/health/route.ts`](../src/app/api/health/route.ts) (`live` & `ready` dengan timeout `<=3s`) lulus [`tests/unit/m0/logger-sentry.test.ts`](../tests/unit/m0/logger-sentry.test.ts), [`tests/unit/m0/health-route.test.ts`](../tests/unit/m0/health-route.test.ts), dan [`tests/integration/test-m7-hardening.test.ts`](../tests/integration/test-m7-hardening.test.ts). | <ul><li>`SENTRY_DSN` live belum dikonfigurasi dan belum ada uji kirim error nyata ke dashboard Sentry produksi (selain itu, `src/lib/sentry.ts` fokus pada server-side `captureModuleError`; apabila tangkapan error React client/edge diperlukan penuh, perlu penambahan `instrumentation.ts` / `sentry.client.config.ts` / `global-error.tsx`).</li><li>External uptime monitor (Better Stack / UptimeRobot / Checkly) pada `GET /api/health?probe=ready` belum dipasang.</li></ul> |
| **`PR-108`** | **Backup Logis Skema `lokaajar` & 1× Restore Drill Berhasil** | `Implemented` | [`scripts/db-backup-restore-drill.ts`](../scripts/db-backup-restore-drill.ts) mengimplementasikan penjaga skema fail-closed (menolak `public`, `auth`, `pg_*`, serta menolak `lokaajar` tanpa `--allow-production-backup`), `execFileSync` array args dengan kredensial via env `PG*`, `pg_dump --schema=<DB_SCHEMA> --format=custom --no-owner --no-privileges`, remap ke skema sementara `lokaajar_restore_drill_<suffix>`, verifikasi paritas tabel/baris/`FORCE RLS`/`TEST-003`, serta `DROP SCHEMA IF EXISTS "<tempSchema>" CASCADE` pada blok `finally`. Mode `--dry-run` dan 12 *unit test* di [`tests/unit/m7/backup-drill-unit.test.ts`](../tests/unit/m7/backup-drill-unit.test.ts) lulus 12/12. | **`pg_dump`, `pg_restore`, dan `psql` tidak terpasang pada PATH lokal Windows.** Eksekusi drill nyata (`pg_dump` -> `pg_restore` ke `lokaajar_restore_drill_*` -> verifikasi paritas & `TEST-003` -> drop) **wajib dijalankan** di runner CI/staging dengan `postgresql-client` serta terhadap snapshot produksi `lokaajar` sebelum pengguna pertama masuk. |
| **`PR-109`** | **Dokumen Hukum & Hak Privasi UU PDP / PP TUNAS** | `Tested` | Halaman publik [`src/app/(public)/syarat-ketentuan/page.tsx`](../src/app/(public)/syarat-ketentuan/page.tsx) & [`src/app/(public)/kebijakan-privasi/page.tsx`](../src/app/(public)/kebijakan-privasi/page.tsx), generator **School DPA** PDF [`src/modules/privacy/dpa-pdf.ts`](../src/modules/privacy/dpa-pdf.ts), ekspor data & siklus hapus tenant 7 hari (`Right to Erasure`) [`src/modules/privacy/service.ts`](../src/modules/privacy/service.ts) + rute `/api/v1/privacy/*` & `/api/v1/tenant/privacy/*`. Lulus [`tests/unit/m6/privacy-unit.test.ts`](../tests/unit/m6/privacy-unit.test.ts), [`tests/integration/test-003-m6-erasure-rls.test.ts`](../tests/integration/test-003-m6-erasure-rls.test.ts), [`tests/e2e/test-008-classroom-games.spec.ts`](../tests/e2e/test-008-classroom-games.spec.ts), dan audit WCAG [`tests/e2e/test-m7-wcag-audit.spec.ts`](../tests/e2e/test-m7-wcag-audit.spec.ts). | Verifikasi `HTTP 200` publik pada domain produksi belum dijalankan; peninjauan hukum formal oleh konsultan hukum tercatat sebagai keputusan terbuka [`OPEN-003`](./DECISIONS.md) / Tier 3 `PR-304`. |
| **`PR-110`** | **Baseline Load Test 500 VUs Ujian Serentak (`TEST-007`)** | `Implemented` | Skrip k6 [`tests/load/exam-500vus.js`](../tests/load/exam-500vus.js) + npm script `test:load` di [`package.json`](../package.json) memodelkan `500` student VUs (`2m` ramp-up → `10m` *jittered* `10–15s` `POST /api/v1/student/exam/sync` → gelombang `POST /api/v1/student/exam/submit` `60s`) + `10` proctor VUs (`GET /api/v1/exam-sessions/:id/monitor` tiap `10s`) dengan threshold `http_req_failed < 0.001`, sync `p(95) <= 400 ms` & `p(99) <= 1000 ms`, dan monitor `p(95) <= 500 ms`. Tervalidasi sintaks ES2022, ESLint, dan Prettier. | **Biner `k6` tidak terpasang pada PATH lokal.** Eksekusi beban nyata 500 VUs terhadap build produksi terisolasi (`lokaajar_test` / `lokaajar_staging`) belum dilakukan dan wajib dijalankan sebelum peluncuran publik pertama. |

---

## 3. Ringkasan Bukti Pengujian Kumulatif (`TEST-001` – `TEST-008` + Audit M7)

Seluruh pengujian lokal & integrasi di bawah dieksekusi terhadap skema uji terisolasi **`lokaajar_test`** (0 sentuhan ke `public`, `auth`, maupun skema produksi `lokaajar`):

### 3.1 Matriks Cakupan Suite Wajib (`TESTING_STRATEGY.md`)

| Suite | Cakupan Kebutuhan | Berkas Uji Terkait | Status Eksekusi Terakhir (`feat/m7-hardening`) |
| :---: | :--- | :--- | :--- |
| **`TEST-001`** | Akurasi CTT ($P, D$, pengecoh, KR-20/Alpha, $N<15$), kalkulasi `total_jp`, nilai e-Rapor, CP Permendikdasmen 13/2025 (0 AI) | `tests/unit/m3/curriculum-jp-unit.test.ts`, `tests/unit/m5/ctt-psychometrics-unit.test.ts`, `tests/unit/m5/gradebook-erapor-unit.test.ts` | **PASS** dalam `pnpm test:unit` (17 berkas, 102 tes lulus) |
| **`TEST-002`** | Better Auth terisolasi, 1 Email Multi-Peran (`switch-role`), `MEMBERSHIP_DEACTIVATED` 403, isolasi ruang `PROCTOR`, *1-device binding* (`409`) | `tests/unit/m1/identity-unit.test.ts`, `tests/integration/test-002-auth-rbac.test.ts`, `tests/integration/test-002-m5-ctt-proctor-rls.test.ts`, `tests/integration/test-004-m4-exam-flow.test.ts` | **PASS** pada `lokaajar_test` dalam `pnpm test:integration` (15 berkas, 36 tes lulus) |
| **`TEST-003`** | Isolasi lintas tenant `FORCE RLS`, peran `NOBYPASSRLS`, nol hak `public`/`auth`, audit log *append-only*, Pustaka Bersama, *Right to Erasure* | `tests/integration/test-003-rls-isolation.test.ts`, `tests/integration/test-003-m3-curriculum-shared-library.test.ts`, `tests/integration/test-003-m4-exam-rls-isolation.test.ts`, `tests/integration/test-003-m6-erasure-rls.test.ts` | **PASS** pada `lokaajar_test` dalam `pnpm test:integration` |
| **`TEST-004`** | Zero answer-key leakage, offline `IndexedDB`, idempotensi `client_seq`, `LATE_CUTOFF` grace window, 3-strike lock & buka kunci pengawas | `tests/unit/m4/exam-engine-unit.test.ts`, `tests/integration/test-004-m4-exam-flow.test.ts`, `tests/e2e/test-004-exam-offline-lock.spec.ts` (`[mobile]` `375×812`) | **PASS** (unit, integrasi & Playwright E2E) |
| **`TEST-005`** | XSS neutralization, magic-bytes upload, impor Excel/Word (0 AI), ekspor DOCX/PDF/XLSX anti-formula-injection, security headers, `429` rate limiting, `/api/health`, redaksi PII log & Sentry, kebersihan system seed | `tests/unit/m0/{env,health-route,logger-sentry,migration-safety-guard}.test.ts`, `tests/unit/m1/excel-storage-unit.test.ts`, `tests/unit/m2/qbank-import-xss-unit.test.ts`, `tests/unit/m3/document-export-unit.test.ts`, `tests/unit/m6/{billing-quota-unit,privacy-unit}.test.ts`, `tests/integration/test-005-m{1,2,3,5,6}-*.test.ts`, `tests/integration/test-m7-hardening.test.ts` | **PASS** (`test-m7-hardening.test.ts` 4/4 PASS + seluruh suite unit/integrasi M0–M6 PASS) |
| **`TEST-006`** | Privasi `ai-gateway` (*zero student PII* ke LLM), PII scrubber, reservasi & *rollback* kuota atomik (`ai_quota_ledger`), idempotensi `Idempotency-Key` | `tests/unit/m2/ai-gateway-unit.test.ts`, `tests/integration/test-006-ai-gateway-quota.test.ts` | **PASS** (dengan *Mock LLM Adapter*) |
| **`TEST-007`** | Uji beban 500 VUs ujian serentak (`exam/sync`, `exam/submit`, `monitor`) | `tests/load/exam-500vus.js` (`pnpm test:load`) | **PENDING EKSEKUSI LIVE** (`k6` belum terpasang di PATH lokal; hanya skrip & lint/format/AST yang terverifikasi) |
| **`TEST-008`** | 3 mode game resmi (`KUIS_SERENTAK`, `TARIK_TAMBANG_TIM`, `TANTANGAN_KELAS`), namespace `lokaajar:game:{sessionId}`, audit WCAG 2.1 AA (Light/Dark, keyboard, touch `>= 44×44 px`) | `tests/unit/m6/classroom-games-unit.test.ts`, `tests/integration/test-008-m6-classroom-games.test.ts`, `tests/e2e/test-008-classroom-games.spec.ts`, `tests/e2e/test-m7-wcag-audit.spec.ts` | **PASS** (Playwright `[desktop]` & `[mobile]` pada `lokaajar_test`) |

### 3.2 Sorotan Verifikasi Khusus Milestone `M7`

1. **Audit Aksesibilitas WCAG 2.1 AA (`tests/e2e/test-m7-wcag-audit.spec.ts`):**
   * Diaudit menggunakan `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) pada **seluruh 13 layar utama (`SCR-00`–`SCR-13C`)** mencakup **34 tampilan/tab/state pada proyek `[desktop]`** (termasuk konteks mobile `375×812`) dan **13 tampilan publik/auth/siswa pada proyek `[mobile]` Pixel 5** dalam **Light Mode** maupun **Dark Mode** dengan hasil **0 pelanggaran *Critical* dan 0 pelanggaran *Serious***.
   * Navigasi keyboard (`Ctrl+K` membuka Command Palette + fokus input pencarian, `Esc` menutup, `focus-visible` ring pada kontrol interaktif) dan ukuran target sentuh mobile `>= 44×44 px` (`SCR-12`, `SCR-13A`, `SCR-13B`, `SCR-13C`) terverifikasi lulus.
   * Perbaikan aksesibilitas minimal yang diterapkan selama audit `M7`: penguatan token kontras Light/Dark (`src/app/globals.css`, `src/components/ui/badge.tsx`), label konten konsisten tombol `Ctrl+K` & profil (`src/components/staff/top-workspace-nav.tsx`), atribut `role="progressbar"` (`src/components/staff/analisis/analisis-workspace.tsx`), `focus-visible` ring pada kontrol form/tabs (`src/components/ui/{tabs,input,select,textarea}.tsx`), area sentuh `>= 44 px` di gerbang siswa (`src/components/student/exam-entry-gate.tsx`), dan region fokus tabel perbandingan (`src/components/public/comparison-section.tsx`).
2. **Pengerasan Keamanan & Redaksi Log/Sentry (`tests/integration/test-m7-hardening.test.ts`):**
   * Penambahan kunci sensitif `studentname`, `nis`, `nisn` serta penyaringan token cookie `lokaajar_exam_session=`, `lokaajar.session_token=`, dan `lokaajar.session_data=` di `src/lib/logger.ts`, plus redaksi `request.url` di `src/lib/sentry.ts`.
   * Teruji `4/4` pada `lokaajar_test`: penegakan `429 RATE_LIMIT_EXCEEDED` + header `Retry-After` numerik, seluruh *HTTP security headers* di `src/middleware.ts`, `0` kebocoran PII pada logger & `redactSentryEvent`, serta kebersihan `seedSystemData()` (`4` plans, `25` CP refs, `0` dummy fixtures).
3. **Backup Logis & Restore Drill Terisolasi (`scripts/db-backup-restore-drill.ts`):**
   * Skrip menolak keras `public`, `auth`, `pg_*`, serta menolak `lokaajar` tanpa `--allow-production-backup`, tidak pernah memanggil `exec`/`execSync`/`supabase db reset`, hanya memulihkan ke skema sementara `lokaajar_restore_drill_<suffix>`, dan selalu mengeksekusi `DROP SCHEMA IF EXISTS "<tempSchema>" CASCADE` pada blok `finally`.
   * Terverifikasi via `--dry-run` pada `lokaajar_test` dan 12 *unit test* di `tests/unit/m7/backup-drill-unit.test.ts` (`12/12 PASS`). Karena `pg_dump`, `pg_restore`, dan `psql` tidak terpasang lokal, drill dump/restore nyata harus dijalankan di CI/staging sebelum peluncuran.

---

## 4. Ringkasan Isolasi Keamanan, Privasi & Koeksistensi Supabase (`NFR-001`–`NFR-008`)

* **Koeksistensi Supabase Bersama (`NFR-004`):** Seluruh **33 tabel domain** dan `__drizzle_migrations` diisolasi ketat via `pgSchema(DB_SCHEMA)`. Peran runtime `lokaajar_app` berstatus `NOBYPASSRLS` dengan nol hak pada `public` maupun `auth`. `pnpm db:guard` memverifikasi 14 berkas SQL dengan `0` pelanggaran.
* **Multi-Tenancy & Audit Trail (`SEC-002`, `SEC-007`):** **27 tabel bertenant** dilindungi `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` dengan transaksi `SET LOCAL app.current_tenant_id` (`withTenantContext`). Tabel `tenant_audit_logs`, `ai_quota_ledger`, dan `exam_proctor_logs` bersifat *append-only* di lapisan hak akses DB dan trigger PostgreSQL.
* **Storage & Realtime (`SEC-002`, `FR-016`):** Unggahan berkas terisolasi di bucket privat `lokaajar-files` berprefiks `tenants/{tenant_id}/` dengan validasi *magic bytes* dan Signed URL `<= 120 detik`; permainan kelas hanya memakai 3 mode resmi Phase 1 MVP (`KUIS_SERENTAK`, `TARIK_TAMBANG_TIM`, `TANTANGAN_KELAS`) melalui kanal `lokaajar:game:{sessionId}` dengan auto-`unsubscribe()`.
* **Bundel Siswa Ultra-Ringan (`NFR-001`):** Route group `(student)` (`/masuk-ujian`, `/ruang-ujian`, `/main`) dipisahkan total dari `(staff)` tanpa impor `@/components/staff/*`, `exceljs`, `docx`, maupun `pdfmake`.

---

## 5. Checklist Promosi Produksi & Go-Live Supabase Bersama (`lokaajar`)

> **Gerbang Otorisasi Wajib (`AGENT_RULES.md` §3):** Setiap tindakan pada fase C–E di bawah (push ke `main`, eksekusi migrasi/bootstrap/seed pada skema produksi `lokaajar`, deployment Vercel produksi, dan tag `v1.0.0`) **WAJIB** memperoleh persetujuan eksplisit pemilik proyek terlebih dahulu.

### Fase A — Penyelesaian Prasyarat Pra-Merge (Lingkungan Non-Produksi)
1. **Scan Rahasia Lokal & CI:** Pasang `gitleaks` lokal (`winget install Gitleaks.Gitleaks`) dan verifikasi `gitleaks detect --config .gitleaks.toml` mengembalikan `0` temuan di seluruh riwayat commit cabang.
2. **Eksekusi Live Restore Drill pada `lokaajar_test`:** Di lingkungan dengan `postgresql-client` (`pg_dump`, `pg_restore`, `psql`, mis. container PostgreSQL 16 / runner Ubuntu CI), jalankan:
   `DB_SCHEMA=lokaajar_test DATABASE_MIGRATION_URL=<test_direct_url> npx tsx scripts/db-backup-restore-drill.ts --source-schema lokaajar_test --with-test-003`
   dan pastikan `rowCountMismatches=0`, `rlsParityPassed=true`, `failClosedRlsProbePassed=true`, `TEST-003` lulus, dan `remainingDrillSchemas=[]`.
3. **Eksekusi Baseline Load Test 500 VUs (`TEST-007`):** Di lingkungan terisolasi dengan biner `k6` terpasang dan build produksi Next.js (`pnpm build && pnpm start`) mengarah ke `lokaajar_test` / `lokaajar_staging`, siapkan token pra-seed siswa/pengawas dan jalankan `pnpm test:load` (`tests/load/exam-500vus.js`). Verifikasi `http_req_failed < 0.001`, sync `P95 <= 400 ms` & `P99 <= 1000 ms`, dan monitor `P95 <= 500 ms`.
4. **Tinjauan Audit Dependensi (`PR-101` Gate 4):** `drizzle-orm` sudah ditingkatkan ke `0.45.4` (menutup `GHSA-gpj5-g38j-94v9`). Tinjau sisa laporan `pnpm audit --audit-level=high` (`25` temuan saat ini: `2 critical` pada `tinypool` via `vitest`, `3 high` pada `postcss` via `next` dan `zod` v3, `20 moderate`) dan dokumentasikan persetujuan mitigasi atau upgrade versi sebelum mempertimbangkan penghapusan `continue-on-error: true` di `.github/workflows/ci.yml`.
5. **Remote GitHub, PR & 8/8 CI Quality Gates:** Tautkan remote GitHub, aktifkan *Branch Protection Rules* pada `main` (wajib *status checks* dari 8 job `.github/workflows/ci.yml`), dorong cabang (`git push`), buka Pull Request ke `main`, pastikan **8/8 Gate hijau**, lalu lakukan *Squash & Merge*.

### Fase B — Konfigurasi Rahasia & Variabel Lingkungan Produksi (Vercel)
6. Setel variabel lingkungan produksi terpisah di proyek Vercel (`CI_CD_DEPLOYMENT.md` §5.2):
   * `NODE_ENV=production`
   * `DB_SCHEMA=lokaajar`
   * `ENABLE_DEMO_SEED=false` *(wajib `false`; ditolak fail-fast oleh `src/lib/env.ts` jika `true`)*
   * `NEXT_PUBLIC_APP_URL=https://lokaajar.id` & `BETTER_AUTH_URL=https://lokaajar.id`
   * `DATABASE_URL` → koneksi **Supavisor Transaction Pooler** (port `6543`, `?pgbouncer=true&sslmode=require`) memakai peran **`lokaajar_app`** (`NOBYPASSRLS`)
   * `DATABASE_MIGRATION_URL` → koneksi **Direct PostgreSQL** (port `5432`, `?sslmode=require`) hanya untuk migrasi & backup terkontrol
   * `BETTER_AUTH_SECRET` dan `EXAM_JWT_SECRET` → kunci acak >= 32 karakter (256-bit) yang **berbeda satu sama lain** dan berbeda dari dev/staging
   * `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=lokaajar-files`, `REALTIME_CHANNEL_PREFIX=lokaajar`
   * `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY` (tier API komersial dengan kebijakan *zero-training*), `AI_TIMEOUT_MS=25000`
   * `PAYMENT_MODE`, `PAYMENT_WEBHOOK_SECRET`, `RESEND_API_KEY`
   * `SENTRY_DSN` (DSN proyek Sentry produksi aktif) & `SENTRY_RELEASE=v1.0.0`

### Fase C — Bootstrap, Backup Snapshot, Migrasi & System Seed Skema Produksi (`lokaajar`)
7. **Bootstrap Skema Produksi Terisolasi (`db:bootstrap`):**
   * Pastikan skema `lokaajar`, peran `lokaajar_app` (`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOBYPASSRLS`, `REVOKE ALL` dari `PUBLIC`), dan bucket privat Storage `lokaajar-files` tersedia di Supabase produksi dengan **0 sentuhan ke `public` dan `auth`**.
   * *Catatan penting:* [`scripts/supabase-bootstrap.sql`](../scripts/supabase-bootstrap.sql) mem-bootstrap `lokaajar_dev` & `lokaajar_test` (untuk dev/CI lokal). Untuk produksi `lokaajar`, siapkan/verifikasi grant khusus skema `lokaajar` kepada `lokaajar_app` serta jalankan verifikasi `db:bootstrap` (`rolbypassrls = false`, bucket `lokaajar-files` privat).
8. **Snapshot Pra-Migrasi Skema `lokaajar` (jika skema sudah berisi objek):**
   * Jalankan backup logis terisolasi via `DATABASE_MIGRATION_URL`:
     `npx tsx scripts/db-backup-restore-drill.ts --source-schema lokaajar --allow-production-backup --backup-only --output-file <path-aman-terenkripsi>`
     (mengeksekusi `pg_dump --schema=lokaajar --format=custom --no-owner --no-privileges`).
9. **Validasi & Migrasi Skema Produksi (`db:guard` + `db:migrate`):**
   * Jalankan `pnpm db:guard` (`0` pelanggaran `public.`/`auth.`).
   * Jalankan `DB_SCHEMA=lokaajar DATABASE_MIGRATION_URL=<prod_direct_url> npx tsx scripts/run-migrations.ts --allow-production` dan verifikasi tabel `"lokaajar"."__drizzle_migrations"` mencatat 13 migrasi (`0000`–`0012`) dengan 0 tabel di `public` atau `auth`.
10. **System Seed & Verifikasi Kebersihan Produksi (`db:seed:system`, `OPS-004`):**
    * Jalankan `DB_SCHEMA=lokaajar DATABASE_MIGRATION_URL=<prod_direct_url> npx tsx src/db/seeds/system-seed.ts --allow-production`.
    * Verifikasi kueri langsung di skema `lokaajar`: `subscription_plans = 4`, `curriculum_cp_references = 25`, dan `tenants = 0`, `auth_users = 0`, `students = 0`, `payment_transactions = 0`.

### Fase D — Deployment Vercel, Domain Kustom, Sentry & Uptime Monitoring
11. **Deploy Produksi & Konfigurasi Domain Kustom TLS (`PR-106`):**
    * Deploy artefak build produksi ke Vercel (`ENABLE_DEMO_SEED=false`), kaitkan domain kustom (`lokaajar.id`), verifikasi sertifikat TLS 1.2/1.3 aktif dan pengalihan otomatis `HTTP -> HTTPS` (`308`).
12. **Post-Deploy Smoke Test (`CI_CD_DEPLOYMENT.md` §7):**
    * `GET https://lokaajar.id/api/health?probe=live` → `HTTP 200` (`status: "live"`).
    * `GET https://lokaajar.id/api/health?probe=ready` → `HTTP 200` (`status: "ready"`, `schema: "lokaajar"`).
    * Periksa header keamanan respons (`Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).
    * Periksa render halaman publik `/`, `/syarat-ketentuan`, `/kebijakan-privasi`, `/masuk`, `/masuk-ujian`, `/main` (`HTTP 200`, 0 error 5xx).
13. **Verifikasi Sentry & Uptime Monitor (`PR-107`):**
    * Uji pengiriman error terkontrol dengan `SENTRY_DSN` aktif dan konfirmasi event muncul di dashboard Sentry dengan tag `release: v1.0.0`, `environment: production`, serta **0 PII/kredensial/cookie/PIN**.
    * Konfigurasikan *external uptime monitor* (Better Stack / UptimeRobot / Checkly) memeriksa `GET https://lokaajar.id/api/health?probe=ready` tiap **1–5 menit** dari minimal 2 wilayah Asia Tenggara (Singapura/Jakarta) dengan notifikasi P1 bila gagal 2× berturut-turut.

### Fase E — Restore Drill Produksi Awal & Tagging SemVer `v1.0.0`
14. **Restore Drill Produksi Sebelum Pengguna Pertama Masuk (`PR-108`):**
    * Ambil `pg_dump --schema=lokaajar --format=custom --no-owner --no-privileges`, uji pemulihan ke skema/DB drill terisolasi (bukan ke skema produksi `lokaajar`), verifikasi paritas jumlah tabel/baris/`FORCE RLS` + `TEST-003`, lalu hapus skema drill sementara dan arsipkan berkas backup terenkripsi ke penyimpanan objek eksternal (retensi 30 hari harian + 3 bulan bulanan).
15. **Rilis Resmi `v1.0.0`:**
    * Setelah seluruh `PR-101`–`PR-110` terbukti berjalan di produksi (`Verified in production`), perbarui status pada tabel pelacakan kesiapan dan buat tag SemVer **`v1.0.0`** pada `main` (atas otorisasi pemilik proyek).

---

## 6. Pelacakan Pasca-MVP (Tier 2 / Tier 3 & Keputusan Terbuka `OPEN-001`–`OPEN-006`)

Item berikut **tidak menghalangi** peluncuran awal Phase 1 MVP (`v1.0.0`), namun wajib dituntaskan sebelum komersialisasi sekolah skala penuh (`docs/PRODUCTION_READINESS.md` §6 & `docs/DECISIONS.md` §4):

* **Tier 2 (`PR-201`–`PR-205`):** Migrasi ke instance database terdedikasi region Jakarta (`asia-southeast2`) dengan PITR aktif (`OPEN-002`), *stress load test* `1.000–2.000` VUs, penggantian rate limiter in-memory ke *distributed store* (Upstash Redis), integrasi live gateway pembayaran Xendit/Midtrans + kesiapan PKP/SIPLah (`OPEN-005`), serta latihan restore & rollback berkala tiap 30 hari.
* **Tier 3 & Keputusan Terbuka (`PR-301`–`PR-304`, `OPEN-001`, `OPEN-003`, `OPEN-004`, `OPEN-006`):** Pendaftaran merek DJKI `LokaAjar` & akuisisi domain `lokaajar.id`, tinjauan hukum formal dokumen ToS/Privasi/School DPA (menjelang berlakunya penuh PP No. 33/2026), validasi lapangan format e-Rapor di sekolah pilot, serta evaluasi *background queue* PDF massal & *Android companion kiosk wrapper*.
