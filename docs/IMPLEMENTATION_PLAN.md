# IMPLEMENTATION_PLAN.md — Peta Jalan Pengembangan & Rencana Implementasi Bertahap: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0), `PRD.md` (v0.1.0), `DESIGN.md` (v0.1.0), `ARCHITECTURE.md` (v0.1.1), `DATABASE_SCHEMA.md` (v0.1.0), `SECURITY_PRIVACY.md` (v0.1.0), `API_CONTRACTS.md` (v0.1.0), `TESTING_STRATEGY.md` (v0.1.0), `CI_CD_DEPLOYMENT.md` (v0.1.0), `PRODUCTION_READINESS.md` (v0.1.0) — *seluruhnya `APPROVED`*  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Strategi Eksekusi

Dokumen ini memecah seluruh spesifikasi **LokaAjar Phase 1 MVP** ke dalam urutan *milestone* yang terukur (`M0`–`M7`), lengkap dengan dependensi teknis, daftar artefak (*deliverables*), peta pengujian wajib, serta **Definition of Done (DoD)** agar implementasi oleh pengembang maupun AI coding agent berjalan terarah, aman bagi **instance Supabase bersama**, dan siap produksi sejak awal.

### Prinsip Eksekusi
1. **Foundation & Security First (`M0`–`M1`):** Isolasi skema `lokaajar`, peran database `NOBYPASSRLS`, Gitleaks, dan 8 CI *quality gates* dibangun sebelum fitur bisnis pertama ditulis.
2. **Vertical Slices yang Dapat Diuji:** Setiap *milestone* menghasilkan alur ujung-ke-ujung (*database → API → UI → automated test*) yang dapat diverifikasi secara mandiri, bukan sekadar lapisan terpisah tanpa uji integrasi.
3. **Strict Scope Discipline:** Fitur Phase 2/3 (PAUD, TOEFL ITP, AI Esai, Avatar Suara, sisa 13 game) dilarang masuk selama `M0`–`M7` berlangsung.
4. **Zero-Touch terhadap Proyek Lain di Supabase:** Seluruh pengembangan lokal dan CI menggunakan PostgreSQL lokal / *ephemeral container* atau skema `lokaajar_dev`; skema produksi `lokaajar` hanya disentuh melalui gerbang migrasi resmi pada `CI_CD_DEPLOYMENT.md`.

---

## 2. Diagram Dependensi Milestone (Phase 1 MVP)

~~~text
[M0: Fondasi, CI/CD, Supabase Schema Isolation & Health]
        |
        v
[M1: Tenant, Better Auth Multi-Role, Kelas/Siswa, CP Seed & RLS]
        |
        v
[M2: Bank Soal 4 Tipe, Impor Excel/Word & AI Gateway (PII-Scrubbed)]
        |
        +------------------------------+
        |                              |
        v                              v
[M3: Administrasi Kurikulum      [M4: Mesin Ujian Offline (IndexedDB),
 Permendikdasmen 13/2025,         3-Strike Anti-Cheat & Live Proctor]
 Pustaka Bersama & DOCX/PDF]           |
        |                              v
        |                        [M5: PTS/PAS, Psikometri CTT,
        |                         Koreksi Esai Manual &
        |                         Buku Nilai + Ekspor e-Rapor]
        |                              |
        +--------------+---------------+
                       |
                       v
        [M6: 3 Mode Game (Supabase Realtime),
         Billing/SPJ & Privasi UU PDP]
                       |
                       v
        [M7: Production Hardening, Load Test k6,
         WCAG Audit, Restore Drill & Launch Gate]
~~~

*(Catatan: `M4` membutuhkan struktur tabel `questions` dari `M2` untuk *snapshot* soal ujian, sehingga urutan linier yang direkomendasikan bagi pengembang tunggal/AI agent adalah **`M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7`**).*

---

## 3. Rincian Milestone Phase 1 MVP (`M0` – `M7`)

### `M0` — Fondasi Proyek, Keamanan Git, CI/CD & Isolasi Skema Supabase (`P0`)
* **Tujuan:** Menyiapkan fondasi repositori, sistem desain dasar, koneksi Supabase terisolasi di skema `lokaajar`, serta pipeline CI/CD sebelum logika bisnis dibangun.
* **Deliverables Utama:**
  * Inisialisasi proyek Next.js (App Router, TypeScript `strict`), Tailwind CSS v4, shadcn/ui, dan token tema *Editorial Academic Clarity* (Light & Dark Mode WCAG 2.1 AA, `DESIGN.md` §2).
  * Konfigurasi validasi variabel lingkungan dengan Zod (`.env.example` sesuai kontrak `CI_CD_DEPLOYMENT.md` §5.2).
  * Pemasangan **Gitleaks** (*pre-commit hook* + CI Gate 1), ESLint, Prettier, dan proteksi branch `main` dengan 8 *quality gates* dasar (`CI_CD_DEPLOYMENT.md` §4).
  * Konfigurasi Drizzle ORM dengan abstraksi `pgSchema(DB_SCHEMA)` dan tabel migrasi terisolasi di dalam skema `lokaajar` (`DATABASE_SCHEMA.md` §1.1), plus skrip *Migration Safety Guard* (menolak referensi `public.*` / `auth.*`).
  * Penyiapan peran database `NOBYPASSRLS`, koneksi Supavisor (`DATABASE_URL`) vs direct (`DATABASE_MIGRATION_URL`), dan bucket privat `lokaajar-files`.
  * Implementasi `GET /api/health` (`live` & `ready`), *structured JSON logger* dengan *PII redaction*, integrasi Sentry (`beforeSend` redaction), serta *HTTP Security Headers* (`HSTS`, `CSP`, `X-Frame-Options: DENY`, `nosniff`).
* **Verifikasi Wajib:** Gate 1–4 & Gate 8 lulus; `/api/health?probe=ready` mengembalikan `HTTP 200` pada skema target tanpa menyentuh `public`.

### `M1` — Inti Tenant, Autentikasi 1 Email Multi-Peran, Data Master & RLS (`P0`)
* **Tujuan:** Menyelesaikan fondasi multi-tenant, autentikasi staf terisolasi di skema `lokaajar`, referensi kurikulum resmi, dan impor massal siswa.
* **Cakupan Kebutuhan:** `FR-001`, `FR-002`, `FR-003`, `FR-004`, `SEC-001`, `SEC-002`, `SCR-01`, `SCR-02`, `SCR-03`.
* **Deliverables Utama:**
  * Migrasi tabel Kelompok A, B, dan C (`subscription_plans`, `curriculum_cp_references`, `auth_*`, `tenants`, `tenant_memberships`, `academic_years`, `classrooms`, `subjects`, `students`, `tenant_subscriptions`, `tenant_audit_logs`) beserta kebijakan **`FORCE ROW LEVEL SECURITY`**.
  * Skrip **System Seed Idempoten** untuk 4 tier paket dan data resmi CP + 8 Dimensi Profil Lulusan Permendikdasmen No. 13/2025 (`OPS-004`).
  * Integrasi **Better Auth** di skema `lokaajar`, alur registrasi sekolah (otomatis uji coba 30 hari / 100 unit AI), *Role Switcher* 1 email multi-peran (`POST /api/v1/auth/switch-role`), dan manajemen guru dengan penegakan kuota paket.
  * Shell navigasi **4 Pilar (*Top Workspace Switcher*)** + *Command Palette* (`Ctrl+K`) + unggah logo kop surat ke `lokaajar-files` (validasi *magic bytes*).
  * Alur 3-langkah impor `.xlsx` siswa (`preview` → validasi per baris → `commit` atomik).
* **Verifikasi Wajib:** Lulus penuh **`TEST-002`** (RBAC & multi-peran) dan **`TEST-003`** (isolasi lintas tenant, `NOBYPASSRLS`, imutabilitas audit log).

### `M2` — Bank Soal 4 Tipe, Impor Word/Excel & AI Gateway (*PII-Scrubbed*) (`P0`)
* **Tujuan:** Membangun repositori soal lintas fitur (ujian & game) serta lapisan `ai-gateway` yang aman secara privasi dan atomik secara kuota.
* **Cakupan Kebutuhan:** `FR-005` (buku besar kuota AI), `FR-009`, `NFR-005`, `NFR-007`, `SEC-004`, `SEC-005`, `SCR-06`.
* **Deliverables Utama:**
  * Migrasi tabel `question_banks`, `questions`, dan `ai_quota_ledger` + kebijakan RLS.
  * CRUD penuh 4 tipe soal (`MCQ`, `SHORT_ANSWER`, `MATCHING`, `ESSAY`) dengan sanitasi HTML anti-XSS, tag topik, tingkat kesulitan, bobot, dan unggah gambar soal (≤1 MB, *signed URL*).
  * Parser & validator impor soal dari template `.xlsx` dan `.docx` (0 unit AI) dengan pratinjau kesalahan per butir.
  * Implementasi modul **`ai-gateway`** (Vercel AI SDK *provider-agnostic*, *allowlist* field kurikulum, *PII-Scrubbing Filter*) terhubung dengan transaksi kuota atomik (`-1` reservasi, `+1 ROLLBACK_FAILURE` jika penyedia AI gagal/*timeout*) dan dukungan `Idempotency-Key`.
  * Endpoint & UI generator hingga 20 draf soal AI (`source: AI_DRAFT`).
* **Verifikasi Wajib:** Lulus penuh **`TEST-006`** (*zero student PII* ke LLM, *PII scrubber*, *rollback* kuota, idempotensi) dan sebagian **`TEST-005`** (XSS & *magic bytes*).

### `M3` — Administrasi Kurikulum Permendikdasmen 13/2025, Pustaka Bersama & Ekspor DOCX/PDF (`P0`–`P1`)
* **Tujuan:** Menghadirkan alur penyusunan dokumen guru terhubung yang siap cetak dan siap dibagikan di internal sekolah.
* **Cakupan Kebutuhan:** `FR-006`, `FR-007`, `FR-008`, `SCR-04`, `SCR-05`.
* **Deliverables Utama:**
  * Migrasi tabel `curriculum_documents` + RLS.
  * Generator terpandu berbasis konteks sekolah (`Mapel/Fase → CP otomatis`, kalkulasi `total_jp` deterministik dari `effective_weeks × jp_per_week`, praktik pedagogis, 8 Dimensi Profil Lulusan, konteks fasilitas kelas) untuk **Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD**.
  * Editor *Split-View* dengan 5 sub-tab (`RPM/Modul Ajar | LKPD | Rubrik | Instrumen | Refleksi`) dan banner wajib *"Draft AI — perlu ditinjau guru"*.
  * Fitur **`Pustaka Bersama`** (visibilitas internal sekolah + aksi *"Salin ke Dokumen Saya"*).
  * Modul `document-export` untuk keluaran **`.docx`** (`docx`) dan **`.pdf` berkop sekolah** (margin A4, blok tanda tangan Guru & Kepala Sekolah).
* **Verifikasi Wajib:** Lulus unit test kalkulasi JP (`TEST-001`), verifikasi validitas file `.docx`/`.pdf` (`TEST-005`), dan isolasi *Pustaka Bersama* antar tenant (`TEST-003`).

### `M4` — Mesin Ujian Offline-Resilient (`IndexedDB`), 3-Strike Anti-Cheat & Live Proctor (`P0`)
* **Tujuan:** Membangun pembeda utama LokaAjar—ujian mobile tanpa aplikasi yang tahan sinyal putus dan dapat diawasi secara real-time.
* **Cakupan Kebutuhan:** `FR-010`, `FR-011`, `FR-012`, `NFR-001`, `NFR-003`, `SEC-001` (JWT siswa), `SEC-003`, `SCR-07`, `SCR-08`, `SCR-12`, `SCR-13` (ujian).
* **Deliverables Utama:**
  * Migrasi tabel `exam_events`, `exam_sessions`, `exam_session_questions` (*snapshot*), `exam_attempts`, `exam_answers`, dan `exam_proctor_logs` + RLS (`exam_events` dibuat pada `M4` agar FK `exam_sessions.exam_event_id` valid).
  * Pemisahan *route group* `(student)` ultra-ringan agar bundel JS layar siswa tetap minimal (`NFR-001`).
  * Alur masuk siswa (`lookup` → `join` → `HttpOnly` *Exam Session JWT* + *1-device binding* + serializer bebas kunci jawaban) dan layar persiapan pra-ujian (*Mode Jangan Ganggu*).
  * Klien offline **IndexedDB (Dexie.js)** + *jittered HTTP batch sync* (10–15 dtk) + `client_seq` idempoten + *server-authoritative timer* + penegakan *grace window* (`30–60 dtk` → `LATE_CUTOFF`) + 4 indikator status sinkronisasi UX.
  * State machine **3-Strike Lock** (`visibilitychange`/`blur`/anti-copy-paste, pencatatan durasi keluar, penguncian ke-3) dan **Layar Pantau Pengawas (`SCR-08`)** (*polling* 10 dtk, 5 metrik, panel *"Perlu Tindakan"*, aksi `Buka Kunci`, `Kumpulkan Paksa`, `Reset Perangkat`, `Tambah Waktu`).
* **Verifikasi Wajib:** Lulus penuh **`TEST-004`** (E2E mobile `375×812` offline/online, 0 kebocoran kunci, idempotensi `client_seq`, *grace window*, 3-strike lock & unlock) dan *1-device binding* (`TEST-002`).

### `M5` — Orkestrasi PTS/PAS, Psikometri CTT, Koreksi Esai Manual & Buku Nilai/e-Rapor (`P0`–`P1`)
* **Tujuan:** Menyelesaikan siklus evaluasi ujung-ke-ujung dari pelaksanaan PTS/PAS sekolah hingga laporan analisis butir soal dan ekspor nilai ke e-Rapor.
* **Cakupan Kebutuhan:** `FR-013`, `FR-014`, `FR-015`, `SCR-07` (PTS/PAS), `SCR-09`, `SCR-10`.
* **Deliverables Utama:**
  * Migrasi tabel `exam_item_analyses`, `gradebook_columns`, `gradebook_entries`, `attendance_sessions`, dan `attendance_records` + RLS (memanfaatkan tabel `exam_events` dari `M4`).
  * Orkestrasi **PTS/PAS satu sekolah**: pembagian ruang/sesi, penetapan `PROCTOR` per ruang (isolasi ruang), rotasi Token Sesi 6 karakter, dan cetak PDF **Kartu Peserta (QR)**, **Daftar Hadir**, serta **Berita Acara** berkop sekolah.
  * Mesin penilaian objektif otomatis (PG, Isian, Menjodohkan), panel samping koreksi esai manual, dan **Mesin Psikometri CTT Deterministik** ($P$, $D$, pengecoh, KR-20/Cronbach's Alpha, guardrail $N<15$, rekomendasi `Pakai Lagi / Perbaiki / Ganti`, daftar `Tuntas / Remedial KKTP` + topik belum dikuasai) + ekspor PDF berkop & Excel.
  * **Buku Nilai & Presensi Ringan (`SCR-10`)** dengan aksi **`Ambil dari Ujian Online`** dan ekspor `.xlsx` **Format Impor e-Rapor** (dengan pencegahan *Excel Formula Injection*).
* **Verifikasi Wajib:** Lulus penuh **`TEST-001`** (akurasi CTT $\le 0,001$ & *edge cases*), isolasi Pengawas antar ruang (`TEST-002`), dan validasi ekspor e-Rapor & PDF (`TEST-005`).

### `M6` — 3 Mode Permainan Kelas (*Supabase Realtime*), Billing/SPJ & Privasi UU PDP (`P1`)
* **Tujuan:** Melengkapi pilar keterlibatan kelas serta fitur komersialisasi dan kepatuhan privasi UU PDP.
* **Cakupan Kebutuhan:** `FR-005` (transaksi & SPJ), `FR-016`, `SEC-006`, `SCR-03` (billing/privasi), `SCR-11`, `SCR-13` (game).
* **Deliverables Utama:**
  * Migrasi tabel `game_sessions`, `game_participants`, `game_responses`, dan `payment_transactions` + RLS.
  * Implementasi **3 Mode Permainan Kelas** (`Kuis Serentak` live & PR tanpa proyektor, `Tarik Tambang Tim` dengan penyeimbangan rata-rata + mode layar terbagi, `Tantangan Kelas` kooperatif) menggunakan **Supabase Realtime** kanal `lokaajar:game:{sessionId}`, validasi skor sisi server, auto-`unsubscribe` saat selesai, dan rekap *"Topik Paling Banyak Salah"*.
  * Modul **`billing-quota`**: adapter pembayaran (Sandbox VA/QRIS + mode simulasi demo portofolio), top-up `+100 unit AI`, dan generator PDF **Surat Penawaran Harga, Invoice, dan Kwitansi SPJ**.
  * Halaman publik **Syarat & Ketentuan**, **Kebijakan Privasi**, unduhan **School DPA**, ekspor arsip data sekolah, dan alur **Penghapusan Data Tenant (*Right to Erasure*)** lengkap dengan pembersihan prefix bucket `lokaajar-files`.
* **Verifikasi Wajib:** Lulus penuh **`TEST-008`** (E2E 3 mode game & kanal Realtime) dan uji *Right to Erasure* pada **`TEST-003`**.

### `M7` — Production Hardening, Load Testing, WCAG Audit, Restore Drill & Launch Gate (`P0`)
* **Tujuan:** Memverifikasi seluruh persyaratan Tier 1 pada `PRODUCTION_READINESS.md` (`PR-101`–`PR-110`) sebelum rilis publik/portofolio final.
* **Cakupan Kebutuhan:** `NFR-001`–`NFR-008`, `OPS-001`–`OPS-008`, `PR-101`–`PR-110`.
* **Deliverables Utama:**
  * Eksekusi **`TEST-007` (k6 Load Test)** minimal 500 VUs ujian serentak terhadap lingkungan uji/staging + optimasi kueri/indeks bila ada latensi melewati ambang (`P95 ≤ 400 ms`).
  * Audit aksesibilitas penuh `@axe-core/playwright` pada seluruh 13 layar (`SCR-01`–`SCR-13`) dalam Light & Dark Mode (0 pelanggaran *Critical/Serious*).
  * Uji *rate limiting* (`429`), verifikasi *security headers*, dan pemeriksaan 0 PII pada log & event Sentry.
  * Eksekusi 1× **Backup Logis & *Restore Drill*** skema `lokaajar` (`pg_dump` → `pg_restore` ke DB uji → lulus `TEST-003`).
  * Verifikasi kebersihan data produksi (0 akun/data *dummy*, *system seed* utuh), aktivasi *external uptime monitor*, *post-deploy smoke test*, dan pemberian tag SemVer `v1.0.0`.
* **Verifikasi Wajib:** Seluruh 10 item Tier 1 (`PR-101`–`PR-110`) berstatus **`Tested`** / **`Verified in production`**.

---

## 4. Struktur Direktori Konseptual yang Direkomendasikan

Struktur berikut memetakan 11 modul domain (`ARCHITECTURE.md` §4) dan memisahkan bundel klien staf vs. siswa:

~~~text
lokaajar/
├── docs/                          # 13 dokumen resmi proyek (PROJECT_BRIEF.md .. DECISIONS.md)
├── src/
│   ├── app/
│   │   ├── (public)/              # Landing, Syarat & Ketentuan, Kebijakan Privasi
│   │   ├── (auth)/                # SCR-01: Masuk, Daftar Sekolah, Gabung via Kode
│   │   ├── (staff)/               # Workspace 4 Pilar Staf (SCR-02..SCR-11)
│   │   ├── (student)/             # Route Group Ultra-Ringan Siswa (SCR-12, SCR-13)
│   │   └── api/
│   │       ├── auth/[...all]/     # Better Auth Handler (skema lokaajar)
│   │       ├── health/            # Liveness & Readiness Probe
│   │       └── v1/                # Route Handlers per modul domain
│   ├── modules/                   # 11 Batas Modul Domain (Logika Bisnis, Zod, Services)
│   │   ├── identity-tenant/
│   │   ├── curriculum-admin/
│   │   ├── question-bank/
│   │   ├── exam-engine/
│   │   ├── psychometrics-ctt/
│   │   ├── gradebook-erapor/
│   │   ├── classroom-games/
│   │   ├── ai-gateway/
│   │   ├── document-export/
│   │   ├── billing-quota/
│   │   └── observability-health/
│   ├── db/
│   │   ├── schema/                # Definisi pgSchema(DB_SCHEMA) + 33 tabel + RLS
│   │   ├── migrations/            # Migrasi Drizzle berversi (khusus skema lokaajar)
│   │   └── seeds/                 # Terpisah tegas: system-seed vs dev-fixtures
│   ├── components/                # Primitif shadcn/ui & komponen bersama
│   └── lib/                       # Env Zod, Logger PII-Redacted, IndexedDB (Dexie), Auth
├── tests/
│   ├── unit/                      # TEST-001, TEST-006
│   ├── integration/               # TEST-002, TEST-003, TEST-005
│   ├── e2e/                       # TEST-004, TEST-008 (Playwright + Axe)
│   └── load/                      # TEST-007 (skrip k6)
└── .github/workflows/             # 8 Automated CI Quality Gates & CD Promotion
~~~

---

## 5. Definition of Done (DoD)

### 5.1 DoD per Milestone (`M0` – `M6`)
Sebuah *milestone* dinyatakan **Selesai (*Done*)** hanya jika seluruh kriteria berikut terpenuhi:
1. Seluruh kebutuhan fungsional (`FR-XXX`) dan keamanan (`SEC-XXX`) dalam cakupan *milestone* terimplementasi sesuai `PRD.md`, `DESIGN.md`, dan `API_CONTRACTS.md`.
2. Seluruh perubahan skema database menggunakan migrasi berversi khusus skema `DB_SCHEMA` (`lokaajar`), lulus *Migration Safety Guard* (0 sentuhan ke `public`/`auth`), dan disertai kebijakan `FORCE RLS`.
3. Seluruh pengujian otomatis terkait *milestone* ditulis dan lulus 100% tanpa *skip*.
4. Seluruh **8 CI Quality Gates** pada Pull Request ke `main` lulus hijau (termasuk Gitleaks dan `next build`).
5. Tidak ada kode *stub*, *placeholder*, atau rahasia ter-*hardcode* yang tersisa.

### 5.2 DoD Tingkat Rilis MVP (`M7` / `v1.0.0`)
1. Seluruh `M0`–`M6` berstatus *Done* dan tergabung di `main`.
2. Seluruh 8 *suite* uji (`TEST-001`–`TEST-008`) lulus 100%, termasuk *load test* 500 VUs dan audit WCAG 2.1 AA.
3. Seluruh 10 persyaratan Tier 1 (`PR-101`–`PR-110`) terverifikasi nyata di produksi (*post-deploy smoke test*, Sentry, uptime monitor, backup & *restore drill* skema `lokaajar`).

---

## 6. Peta Jalan Pasca-MVP (Terpisah dari Phase 1)

| Fase | Ruang Lingkup Terencana | Prasyarat Utama |
| :--- | :--- | :--- |
| **Phase 2 (Ekspansi Produk & Komersialisasi)** | Mode khusus PAUD/TK (non-AI + refleksi orang tua), Simulasi TOEFL ITP (audio pra-generasi via CDN), Saran Penilaian Esai AI (tunggal & pemeriksa kedua), migrasi database terdedikasi region **Jakarta (`asia-southeast2`)** (`PR-201`), *distributed rate limiter* (`PR-203`), gateway pembayaran live + SIPLah/PKP (`PR-204`), dan evaluasi *Android companion kiosk wrapper*. | Validasi pilot Phase 1 MVP & terpenuhinya Tier 2 (`PR-201`–`PR-205`). |
| **Phase 3 (Skala & Peningkatan Lanjutan)** | Opsi aksesibilitas ringan (TTS "Bacakan" & font disleksia), Hub Video Pembelajaran / Jurnal 7 KAIH (jika diminta sekolah pilot), *background queue* PDF massal (`PR-301`), pemisahan engine Realtime game jika melampaui kuota Supabase (`PR-302`), *synthetic monitoring* (`PR-303`), serta tinjauan hukum merek DJKI & audit UU PDP formal (`PR-304`). | Pertumbuhan aktif puluhan–ratusan sekolah & terpenuhinya Tier 3. |