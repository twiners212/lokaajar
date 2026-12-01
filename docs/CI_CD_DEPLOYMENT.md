# CI_CD_DEPLOYMENT.md — Strategi Branching, CI/CD Quality Gates & Deployment: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`), `DATABASE_SCHEMA.md` (v0.1.0 — `APPROVED`), `SECURITY_PRIVACY.md` (v0.1.0 — `APPROVED`), `TESTING_STRATEGY.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Prinsip Operasional

Dokumen ini menetapkan aturan keamanan Git, strategi *branching*, 8 *automated quality gates* pada pipeline CI (GitHub Actions), pemisahan lingkungan dan rahasia (*environment & secret isolation*), gerbang migrasi aman untuk **Supabase bersama (*shared Supabase instance*)**, serta alur promosi rilis ke **Vercel** untuk **LokaAjar Phase 1 MVP**.

### Prinsip Operasional Inti
1. **Zero Direct Push ke `main`:** Seluruh perubahan wajib melalui *Pull Request (PR)* dan lulus 100% *quality gates* otomatis sebelum *merge*.
2. **Production Build ≠ Dev Server:** Keberhasilan `next dev` tidak pernah dianggap bukti kesiapan rilis; setiap PR wajib lulus verifikasi `production build` penuh.
3. **Migrasi Terisolasi & Terkontrol (`NFR-004`, `OPS-003`):** Pipeline migrasi hanya menargetkan skema `DB_SCHEMA` (default: `lokaajar`), menggunakan koneksi langsung terpisah (`DATABASE_MIGRATION_URL`), dan secara otomatis menolak berkas migrasi yang menyentuh skema `public` atau `auth`.
4. **Pemisahan Total Lingkungan (`OPS-002`):** Kredensial, database/skema, rahasia sesi (`BETTER_AUTH_SECRET`, `EXAM_JWT_SECRET`), callback URL, dan webhook terpisah tegas antara `development`, `staging/preview`, dan `production`.

---

## 2. Keamanan Git & Manajemen Rahasia (`OPS-001`, `SEC-007`)

### 2.1 Pencegahan Kebocoran Rahasia (*Secret Scanning*)
* **Pre-Commit Lokal:** Pemindaian **Gitleaks** wajib dipasang di *pre-commit hook* agar kredensial/API key langsung terblokir sebelum masuk ke riwayat commit lokal.
* **CI Gate:** Setiap *push* dan *Pull Request* menjalankan pemindaian Gitleaks atas seluruh diff dan riwayat commit cabang. PR yang mengandung temuan rahasia otomatis diblokir (*hard fail*).
* **Kontrak `.env.example`:** Repositori wajib menyimpan `.env.example` berisi seluruh kunci variabel lingkungan dengan nilai *placeholder* terdokumentasi dan **tanpa** satu pun rahasia asli. File `.env`, `.env.local`, dan `.env.*.local` wajib terdaftar di `.gitignore`.

### 2.2 Prosedur Tanggap Kebocoran Rahasia (*Secret Leak Remediation*)
Jika rahasia (mis. `DATABASE_URL`, `EXAM_JWT_SECRET`, atau API Key LLM) sempat ter-commit ke Git:
1. **Rotasi Segera (Prioritas #1):** Anggap rahasia sudah bocor permanen; segera putar (*rotate/revoke*) kredensial di Supabase, Vercel, atau penyedia LLM dalam hitungan menit.
2. **Audit Akses:** Periksa log koneksi Supabase/penyedia API untuk memastikan tidak ada penyalahgunaan.
3. **Pembersihan Riwayat Git:** Bersihkan objek rahasia dari riwayat Git menggunakan *history rewrite* (`git filter-repo`) dan *force-push* terkoordinasi, lalu verifikasi ulang dengan Gitleaks.

---

## 3. Strategi Branching, Pull Request & Versi Rilis (`OPS-002`)

### 3.1 Model Branching (*Trunk-Based Development Ringan*)
* **`main` (Protected Production Branch):** Selalu dalam keadaan siap rilis (*deployable*). Setiap *merge* ke `main` memicu alur promosi produksi (termasuk verifikasi migrasi skema `lokaajar`).
* **`feat/<topik>`, `fix/<topik>`, `chore/<topik>`, `docs/<topik>`:** Cabang kerja berumur pendek yang dibuat dari `main` terbaru.
* **Konvensi Commit:** Menggunakan *Conventional Commits* (`feat:`, `fix:`, `perf:`, `security:`, `docs:`, `test:`, `chore:`) untuk memudahkan pembuatan *changelog* dan audit rilis.

### 3.2 Aturan Perlindungan Branch `main` (*Branch Protection Rules*)
* Dilarang *push* langsung dan dilarang *force-push* ke `main`.
* Wajib lulus seluruh **8 Automated Quality Gates** sebelum tombol *Merge* aktif.
* Wajib *branch up-to-date* dengan `main` sebelum *merge* (mencegah konflik migrasi skema berurutan).
* Menggunakan *Squash & Merge* (atau *Rebase*) agar riwayat `main` bersih dan mudah di-*revert* saat insiden.

### 3.3 Versi Rilis (*Semantic Versioning*)
* Setiap rilis produksi ditandai dengan tag Git berformat **SemVer** (`v1.0.0`, `v1.0.1`, `v1.1.0`), dan tag tersebut diteruskan ke **Sentry** (`SENTRY_RELEASE`) serta log aplikasi untuk korelasi error per rilis.

---

## 4. Pipeline CI/CD & 8 Automated Quality Gates (`OPS-003`)

~~~text
[Developer Push / PR]
        |
        v
+-----------------------------------------------------------------------+
|                GITHUB ACTIONS CI PIPELINE (PRE-MERGE)                 |
|                                                                       |
|  Gate 1: Secret Scanning (Gitleaks — diff & history)                  |
|  Gate 2: Linting & Formatting Check (ESLint + Prettier)               |
|  Gate 3: Static Type Checking (TypeScript strict --noEmit)            |
|  Gate 4: Dependency Vulnerability & License Audit (pnpm audit)        |
|  Gate 5: Unit Tests (Vitest — TEST-001 CTT, TEST-006 AI/PII, Zod)     |
|  Gate 6: Integration & RLS Tests (Vitest + Ephemeral Postgres 16      |
|          Container, skema lokaajar — TEST-002, TEST-003, TEST-005)    |
|  Gate 7: E2E Critical Flows (Playwright — TEST-004 Offline/3-Strike,  |
|          TEST-008 Game & Axe WCAG 2.1 AA)                             |
|  Gate 8: Production Build Verification (next build — 0 error)         |
+-----------------------------------+-----------------------------------+
                                    | (Semua 8 Gate LULUS + PR Disetujui)
                                    v
                       [Merge ke Branch `main`]
                                    |
                                    v
+-----------------------------------------------------------------------+
|              PRE-DEPLOY & PRODUCTION PROMOTION (CD)                   |
|                                                                       |
|  Step 1: Migration Safety Guard (cek 0 referensi `public` / `auth`)   |
|  Step 2: Backup Snapshot Logis Skema (`pg_dump --schema=lokaajar`)    |
|  Step 3: Apply Versioned Migrations (via DATABASE_MIGRATION_URL:5432) |
|  Step 4: Idempotent System Seed (Plans & CP Permendikdasmen 13/2025)  |
|  Step 5: Vercel Production Deployment + Immutable Build Artifact      |
|  Step 6: Post-Deploy Smoke Test (`/api/health?probe=ready` + Auth)    |
|  Step 7: Tag Git SemVer + Notify Sentry Release                       |
+-----------------------------------------------------------------------+
~~~

### Ringkasan 8 Quality Gates Wajib
| Gate | Pemeriksaan Otomatis | Kebijakan Kelulusan |
| :-: | :--- | :--- |
| **1** | **Secret Scanning (Gitleaks)** | 0 temuan rahasia/token pada commit & PR. |
| **2** | **Lint & Format** | 0 error lint dan 100% sesuai format kode repositori. |
| **3** | **Static Type Check** | 0 error TypeScript (`strict` mode). |
| **4** | **Dependency & License Audit** | 0 kerentanan *Critical/High* tanpa mitigasi terdokumentasi; bebas lisensi tidak kompatibel. |
| **5** | **Unit Tests (`TEST-001`, `TEST-006`)** | 100% lulus; cakupan cabang ≥90% untuk modul CTT, kuota AI, dan *PII scrubber*. |
| **6** | **Integration & RLS Tests (`TEST-002`, `TEST-003`, `TEST-005`)** | 100% lulus terhadap *ephemeral PostgreSQL 16 service container* (bukan Supabase produksi), memverifikasi `NOBYPASSRLS`, koeksistensi skema `lokaajar`, dan isolasi lintas tenant. |
| **7** | **E2E Tests (`TEST-004`, `TEST-008`)** | 100% lulus untuk alur kritis (login multi-peran, ujian offline/online, 3-strike lock/unlock, ekspor e-Rapor, 3 game, dan 0 pelanggaran WCAG *Critical/Serious*). |
| **8** | **Production Build Verification** | `next build` sukses penuh dengan *zero build errors* dan validasi env skema build. |

---

## 5. Isolasi Konfigurasi Lingkungan & Variabel Env (`OPS-002`, `OPS-004`)

### 5.1 Matriks Pemisahan Lingkungan
| Dimensi | `development` (Lokal) | `staging / preview` (PR Vercel) | `production` (Live) |
| :--- | :--- | :--- | :--- |
| **Database Target** | PostgreSQL Docker lokal atau skema `lokaajar_dev` | Skema `lokaajar_staging` (atau DB uji terpisah) | Skema `lokaajar` pada Supabase aktif |
| **Storage Bucket** | `lokaajar-files-dev` (atau prefix `dev/`) | `lokaajar-files-staging` (atau prefix `staging/`) | `lokaajar-files` (privat, Signed URL ≤120 dtk) |
| **Realtime Namespace** | `lokaajar_dev:game:*` | `lokaajar_staging:game:*` | `lokaajar:game:*` |
| **Mode Demo / Fixture** | Diizinkan (`ENABLE_DEMO_SEED=true`) | Diizinkan terbatas (data uji terisolasi) | **Dilarang keras** (`ENABLE_DEMO_SEED=false`) |
| **AI Provider & Payment** | Mock / Sandbox API key | Sandbox API key | API key produksi terpisah (zero-training tier) |
| **Secrets (`AUTH` & `JWT`)** | Kunci acak lokal | Kunci acak khusus staging | Kunci acak 256-bit khusus produksi |

### 5.2 Skema Variabel Lingkungan Wajib (`.env.example` Contract)
Seluruh variabel berikut divalidasi saat *boot* aplikasi menggunakan skema **Zod** (*fail-fast* jika ada variabel kritis yang hilang):

~~~text
# --- Aplikasi & Lingkungan ---
NODE_ENV=development|test|production
NEXT_PUBLIC_APP_URL=https://lokaajar.id
DB_SCHEMA=lokaajar
ENABLE_DEMO_SEED=false

# --- Database Supabase Bersama (Terpisah antara Runtime vs Migrasi) ---
DATABASE_URL=postgresql://<lokaajar_app_user>:<pass>@<pooler-host>:6543/postgres?pgbouncer=true
DATABASE_MIGRATION_URL=postgresql://<lokaajar_migrator>:<pass>@<direct-host>:5432/postgres

# --- Supabase Realtime & Storage ---
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key-server-only>
SUPABASE_STORAGE_BUCKET=lokaajar-files
REALTIME_CHANNEL_PREFIX=lokaajar

# --- Autentikasi & Keamanan Sesi (Wajib Berbeda) ---
BETTER_AUTH_SECRET=<min-32-byte-random-hex>
BETTER_AUTH_URL=https://lokaajar.id
EXAM_JWT_SECRET=<min-32-byte-random-hex-distinct>

# --- AI Gateway (Provider-Agnostic) ---
AI_PROVIDER=google|anthropic
AI_MODEL=<configured-flash-model> # contoh: gemini-2.5-flash-lite atau claude-haiku-4-5
AI_API_KEY=<server-only-api-key>
AI_TIMEOUT_MS=25000

# --- Pembayaran, Email & Observabilitas ---
PAYMENT_MODE=demo_simulation|xendit_sandbox|midtrans_sandbox
PAYMENT_WEBHOOK_SECRET=<secret>
RESEND_API_KEY=<api-key>
SENTRY_DSN=<dsn>
SENTRY_RELEASE=<semver-or-sha>
~~~

* **Catatan Keamanan `SUPABASE_SERVICE_ROLE_KEY`:** Hanya digunakan di sisi server untuk operasi Storage terkontrol (penerbitan *Signed URL* privat pada bucket `lokaajar-files`) dan **tidak pernah** diekspos ke klien maupun dipakai untuk kueri SQL yang melewati RLS.

---

## 6. Tata Kelola Migrasi & Kebersihan Data Rilis (*Shared Supabase Safety*, `OPS-003`, `OPS-004`)

### 6.1 Gerbang Keamanan Migrasi Sebelum Deploy (*Pre-Deploy Migration Gate*)
1. **Inspeksi Statis Berkas SQL Migrasi:** Pipeline memverifikasi bahwa berkas migrasi baru hanya beroperasi pada skema `DB_SCHEMA` (`lokaajar`) dan **menolak otomatis** jika terdeteksi perintah `DROP SCHEMA`, `TRUNCATE`, atau modifikasi pada `public.*` / `auth.*`.
2. **Pola *Expand-and-Contract*:** Setiap perubahan skema produksi yang tidak kompatibel mundur (ganti nama/hapus kolom) wajib dipecah menjadi 2 rilis:
   * *Rilis 1 (Expand):* Tambah kolom/tabel baru, tulis ganda (*dual-write*) bila perlu, tetap kompatibel dengan versi aplikasi sebelumnya.
   * *Rilis 2 (Contract):* Setelah versi baru stabil dan *rollback* tidak lagi dibutuhkan, hapus kolom lama pada rilis berikutnya.
3. **Urutan Eksekusi Aman:** Migrasi skema dijalankan **sebelum** lalu lintas produksi dialihkan ke build Vercel baru (karena migrasi bersifat *backward-compatible*), didahului *logical snapshot* cepat khusus skema `lokaajar`.

### 6.2 Kebersihan Data Pra-Rilis (*Seed & Dummy Data Hygiene*, `OPS-004`)
* **System Seed Idempoten:** Dijalankan otomatis pasca-migrasi untuk memastikan 4 paket pada `subscription_plans` dan referensi resmi `curriculum_cp_references` (Permendikdasmen 13/2025) selalu mutakhir tanpa menduplikasi baris.
* **Prosedur Pembersihan Pra-Rilis Publik:** Sebelum membuka akses publik/pilot pertama, jalankan prosedur verifikasi kebersihan produksi untuk memastikan **0 akun uji, 0 sekolah dummy, dan 0 transaksi simulasi** tersisa di skema `lokaajar`, sementara seluruh *system seed* tetap utuh 100%.

---

## 7. Penanganan Artefak Build, Smoke Test & Pemulihan Kegagalan (`OPS-003`)

1. **Retensi Artefak Build:** Vercel menyimpan seluruh *deployment build* sebelumnya secara *immutable*, memungkinkan *instant rollback* aplikasi dalam <60 detik tanpa perlu *rebuild*.
2. **Post-Deploy Smoke Test Otomatis:** Segera setelah *deployment* produksi aktif, pipeline mengeksekusi pemeriksaan otomatis:
   * `GET /api/health?probe=live` mengembalikan `HTTP 200`.
   * `GET /api/health?probe=ready` mengembalikan `HTTP 200` (`status: "ready"`, memverifikasi koneksi Supavisor ke skema `lokaajar`).
   * Verifikasi keberadaan *HTTP security headers* (`HSTS`, `CSP`, `X-Frame-Options: DENY`, `nosniff`).
   * Verifikasi halaman login (`/auth/sign-in`) dan gerbang siswa (`/ujian`) merender tanpa error 5xx.
3. **Pemulihan Kegagalan Deploy (*Failure Recovery*):**
   * Jika migrasi gagal pada Step 3: *deployment* aplikasi dibatalkan otomatis (versi produksi lama tetap melayani pengguna tanpa gangguan).
   * Jika *smoke test* gagal pada Step 6: lakukan *instant rollback* ke *deployment* Vercel sebelumnya yang stabil (aman karena migrasi mematuhi pola *expand-and-contract*) dan ikuti prosedur rinci di `PRODUCTION_READINESS.md`.