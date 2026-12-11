# DECISIONS.md — Log Keputusan Produk & Arsitektur (PDR & ADR): LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.2.0  
**Date:** 11 Desember 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** Seluruh dokumen *baseline* (`PROJECT_BRIEF.md` v0.2.0 hingga `AGENT_RULES.md` v0.1.0)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Konvensi Status

Dokumen ini menjadi sumber kebenaran terpusat untuk seluruh **Keputusan Produk (`PDR-XXX`)** dan **Keputusan Arsitektur/Operasional (`ADR-XXX`)** pada proyek **LokaAjar**, termasuk resolusi resmi atas seluruh kontradiksi yang ditemukan pada dokumen referensi.

### Legenda Status Keputusan
* **`APPROVED`:** Keputusan telah disetujui secara eksplisit oleh pemilik proyek dan menjadi *baseline* wajib bagi implementasi.
* **`PROPOSED`:** Usulan keputusan lanjutan yang belum dikunci.
* **`OPEN`:** Keputusan yang sengaja dibiarkan terbuka untuk divalidasi pada tahap pilot atau sebelum komersialisasi publik (Phase 2+).
* **`SUPERSEDED`:** Keputusan lama yang telah digantikan oleh keputusan baru (tetap dicatat untuk jejak audit).

---

## 2. Daftar Keputusan Produk (`PDR-XXX`)

### `PDR-001` — Identitas Merek Independen (`LokaAjar`) & Mitigasi Benturan Merek
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menetapkan **LokaAjar** (target domain `lokaajar.id`) sebagai nama produk resmi, serta melarang penggunaan nama *"Jelajah Ilmu"* untuk fitur/game apa pun.
* **Konteks & Rasional:** Referensi menggunakan nama *Mejapintar* dan nama game *"Jelajah Ilmu"* yang bertabrakan langsung dengan LMS K-12 milik Acer Indonesia (`jelajahilmu.com`). *LokaAjar* independen dari seluruh kompetitor lokal, ringkas, formal untuk pengadaan sekolah/yayasan, dan fleksibel untuk ekspansi jangka panjang.
* **Dampak Dokumen:** `PROJECT_BRIEF.md`, `PRD.md`, `DESIGN.md`, `AGENT_RULES.md`.

### `PDR-002` — Penyempitan Ruang Lingkup Phase 1 MVP (4 Pilar Terintegrasi)
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Memfokuskan Phase 1 MVP pada 4 pilar terintegrasi: (1) Inti Tenant, 1 Email Multi-Peran & CP Permendikdasmen 13/2025; (2) Administrasi Guru AI *Draft-First* + DOCX/PDF + Pustaka Bersama; (3) CBT Ponsel Offline-Resilient + 3-Strike Anti-Cheat + PTS/PAS + Psikometri CTT + Buku Nilai/e-Rapor Export; dan (4) **3 Mode Permainan Kelas** (`Kuis Serentak`, `Tarik Tambang Tim`, `Tantangan Kelas`).
* **Fitur Ditunda Eksplisit:** Mode PAUD/TK, Simulasi TOEFL ITP, Saran Penilaian Esai AI, Hub Video Pembelajaran, Jurnal 7 KAIH, TTS "Bacakan"/font disleksia, sisa 13 game arcade/fisika, serta **Tanya AI di Kelas (Avatar Suara)**.
* **Rasional:** Mencegah jebakan membangun "4 produk sekaligus" yang melemahkan keandalan mesin ujian dan membengkakkan biaya operasional/QA.
* **Dampak Dokumen:** `PROJECT_BRIEF.md`, `PRD.md`, `IMPLEMENTATION_PLAN.md`, `AGENT_RULES.md`.

### `PDR-003` — Arah UI/UX Independen (*Editorial Academic Clarity*) & Navigasi 4 Pilar
* **Status:** `APPROVED` (30 November 2026; dikunci ulang 11 Desember 2026 oleh pemilik proyek — mengesampingkan `PDR-006`)
* **Keputusan:** Mengadopsi desain *Editorial Academic Clarity* (palet *Warm Paper* `#FAF9F6` / `#0F141E`, kartu `#FFFFFF` / `#171F2E`, aksen tunggal *Deep Cobalt* `#1E40AF` / `#60A5FA`, tint `#EFF6FF`, border flat `1px #DDE2EC`, radius `6px`/`8px`, nol drop shadow pada kartu standar, nol aksen ungu/violet, serta tipografi `Plus Jakarta Sans`, `Instrument Serif`, dan `JetBrains Mono` dengan `tabular-nums`, WCAG 2.1 AA) dengan navigasi **Top Workspace Switcher 4 Pilar**, layar siswa *zero-chrome*, dan Hero Landing *Signal-Led Editorial Crowd* (`LOKAAJAR_UI_REDESIGN_BLUEPRINT.md`).
* **Rasional:** Menghindari kloning visual referensi (sidebar hijau tua + CTA kuning + tombol WhatsApp melayang) sekaligus menjaga ketenangan visual akademik yang tegas, konsisten, dan bebas aksen ungu di ruang kerja staf, layar siswa, dan landing page publik.
* **Dampak Dokumen:** `DESIGN.md`, `LOKAAJAR_UI_REDESIGN_BLUEPRINT.md`, `TESTING_STRATEGY.md` (`TEST-008`), `AGENT_RULES.md`, `src/app/globals.css`, `src/app/layout.tsx`.

### `PDR-004` — Resolusi Kontradiksi Referensi: 1 Email Multi-Peran, Tanpa Batas Ujian Harian & Uji Coba 30 Hari
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menyelesaikan kontradiksi antara `mejapintar_reference.md` dan `mejapintar-homepage-full-2026-11-25.pdf` dengan menetapkan aturan resmi LokaAjar:
  1. **1 Email Multi-Peran (Native RBAC):** Menghapus *workaround* `nama+guru@gmail.com` (PDF hlm. 17) dan menggunakan *Role Switcher* asli pada 1 email (`FR-002`).
  2. **Hapus Batas Ujian Harian (30/50/70):** Mengganti kontradiksi batas harian vs serentak (PDF hlm. 9 vs hlm. 15) dengan **kuis harian tanpa batas** dan batas **peserta serentak (*concurrent*)** yang jelas (`60 / 200 / 500`) (`FR-005`).
  3. **Uji Coba 30 Hari Tanpa Tagihan Otomatis:** Memilih durasi 30 hari (selaras siklus penilaian bulanan/PTS sekolah) dengan 100 unit AI dan `auto_renew = false`.
  4. **Game PR Tersedia di Semua Paket:** Tidak mengunci mode PR (`Kuis Serentak` tanpa proyektor) pada Paket Hemat karena biaya marginal HTTP-nya sangat rendah.
* **Dampak Dokumen:** `PROJECT_BRIEF.md`, `PRD.md`, `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`.

### `PDR-005` — Bahasa Dokumentasi Proyek
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Seluruh rangkaian 13 dokumen proyek disusun dalam **Bahasa Indonesia**, dengan mempertahankan ID penelusuran standar (`FR-XXX`, `NFR-XXX`, `SEC-XXX`, `OPS-XXX`, `TEST-XXX`, `PR-XXX`, `PDR-XXX`, `ADR-XXX`) dan istilah teknis/kode baku.
* **Dampak Dokumen:** Seluruh 13 dokumen proyek.

### `PDR-006` — Evolusi Tema Visual ke *Enterprise Mod 2* (OKLCH + Guardrail WCAG 2.1 AA)
* **Status:** `SUPERSEDED` (11 Desember 2026 — digantikan oleh penguncian ulang `PDR-003` *Editorial Academic Clarity* pada `docs/LOKAAJAR_UI_REDESIGN_BLUEPRINT.md`)
* **Keputusan:** Sempat memperbarui palet dan tipografi ke sistem token **Enterprise Mod 2** (`DESIGN.md` v0.2.0) berbasis OKLCH (`#FDFDFF`, `#0F62FE`, `#8C71FF`, `#6B46FF`) serta tipografi `Inter`, `Merriweather`, dan `JetBrains Mono`. Keputusan ini secara resmi dinyatakan `SUPERSEDED` oleh pemilik proyek untuk mengembalikan identitas visual murni *Editorial Academic Clarity* (`#FAF9F6` Warm Paper, `#1E40AF` Deep Cobalt, border flat `1px #DDE2EC`, radius `6px`/`8px`, `Plus Jakarta Sans` + `Instrument Serif` + `JetBrains Mono`, nol warna ungu/violet).
* **Dampak Dokumen:** `DESIGN.md` (v0.3.0), `LOKAAJAR_UI_REDESIGN_BLUEPRINT.md`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/opengraph-image.tsx`, `src/app/manifest.ts`, dan primitif UI.

---

## 3. Daftar Keputusan Arsitektur & Operasional (`ADR-XXX`)

### `ADR-001` — Modular Monolith Next.js App Router + Pemisahan Route Group Siswa
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Membangun backend dan frontend dalam satu proyek **Next.js App Router + TypeScript** yang terbagi atas 11 modul domain internal (`src/modules/*`) dan memisahkan *route group* staf `(staff)` dari runner siswa `(student)`.
* **Alternatif yang Dipertimbangkan:** Memisah layanan backend terpisah (mis. Express/Rust) sejak awal.
* **Rasional & Trade-Off:** Mempercepat pengembangan MVP portofolio, menjaga *end-to-end type safety* dengan Zod/Drizzle, dan menekan ukuran bundel JS layar siswa (`NFR-001`). *Trade-off:* Batas *timeout* fungsi serverless diatasi dengan generator PDF ringan berbasis JS/Node dan streaming AI.
* **Dampak Dokumen:** `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`.

### `ADR-002` — Koeksistensi Supabase Bersama via Custom Schema `lokaajar` (`DB_SCHEMA`)
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menggunakan **instance Supabase PostgreSQL yang sudah aktif** dengan mengisolasi seluruh objek database LokaAjar (33 tabel, enum, indeks, kebijakan RLS, dan tabel migrasi Drizzle) di dalam **PostgreSQL Custom Schema** yang dapat dikonfigurasi (`DB_SCHEMA=lokaajar`), dilengkapi bucket Storage privat `lokaajar-files` dan namespace Realtime `lokaajar:game:*`.
* **Alternatif yang Dipertimbangkan:** (a) Menyewa instance database terpisah (menambah biaya untuk tahap portofolio); (b) Berbagi skema `public` dengan prefix tabel saja (lebih rentan benturan migrasi dan *human error*).
* **Rasional & Trade-Off:** Aman berdampingan dengan proyek lain di Supabase yang sama tanpa menyentuh `public`/`auth`, sekaligus memudahkan migrasi keluar (`pg_dump --schema=lokaajar`) saat skala komersial nanti. *Trade-off:* Wajib menerapkan *Migration Safety Guard*, peran DB `NOBYPASSRLS`, dan larangan keras `db:reset` global.
* **Dampak Dokumen:** `PROJECT_BRIEF.md`, `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_PRIVACY.md`, `CI_CD_DEPLOYMENT.md`, `PRODUCTION_READINESS.md`, `AGENT_RULES.md`.

### `ADR-003` — Better Auth Terisolasi di Skema `lokaajar` + Scoped Exam Session JWT untuk Siswa
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menggunakan **Better Auth** dengan tabel autentikasi disimpan di dalam skema `lokaajar` (tidak berbagi `auth.users` Supabase) untuk staf, serta menggunakan **Scoped Short-Lived Exam Session JWT (`HttpOnly` Cookie) + *1-Device Binding*** untuk siswa tanpa akun permanen.
* **Rasional:** Mencegah tabrakan akun/email dengan proyek lain di Supabase bersama, mendukung 1 email multi-peran secara native, dan memenuhi prinsip *data minimization* anak (UU PDP Pasal 25 & PP TUNAS).
* **Dampak Dokumen:** `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_PRIVACY.md`, `API_CONTRACTS.md`.

### `ADR-004` — Pemisahan Jalur Sinkronisasi Ujian (*IndexedDB* + HTTP Batch) vs. Permainan (*Supabase Realtime*)
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menjalankan sinkronisasi ujian melalui **IndexedDB (Dexie.js) + *Jittered HTTP Batch Upsert* (10–15 dtk)** via Supavisor Transaction Pooling (port `6543`), sementara **Supabase Realtime** (Broadcast & Presence) hanya digunakan untuk 3 mode permainan kelas (`lokaajar:game:{sessionId}`).
* **Alternatif yang Dipertimbangkan:** Menggunakan WebSocket/Supabase Realtime atau Cloudflare Durable Objects untuk ujian sekaligus game.
* **Rasional & Trade-Off:** Menghindari kelelahan batas koneksi WebSocket Supabase saat ratusan siswa mengikuti PTS/PAS serentak, jauh lebih tahan pemutusan sinyal 3G/4G, dan tidak membutuhkan infrastruktur tambahan di luar Supabase + Vercel pada tahap MVP.
* **Dampak Dokumen:** `ARCHITECTURE.md`, `API_CONTRACTS.md`, `TESTING_STRATEGY.md`.

### `ADR-005` — Mesin Evaluasi Deterministik (CTT, JP, Skor Game) & *Provider-Agnostic AI Gateway*
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Seluruh perhitungan psikometri CTT ($P$, $D$, pengecoh, KR-20/Cronbach's Alpha), kalkulasi `total_jp` Prota/Promes, penilaian objektif, dan validasi skor 3 game dijalankan **100% deterministik di backend**. Seluruh panggilan LLM melewati modul internal **`ai-gateway`** (Vercel AI SDK + *PII-Scrubbing Filter* + reservasi & *rollback* kuota atomik).
* **Rasional:** Menjamin akurasi matematis tanpa halusinasi LLM, menjaga biaya AI = 0 pada fitur evaluasi, memastikan 0 PII siswa keluar ke penyedia LLM (`SEC-005`), dan melindungi produk dari perubahan tarif/depresiasi model API pada Januari 2027.
* **Dampak Dokumen:** `PRD.md`, `ARCHITECTURE.md`, `SECURITY_PRIVACY.md`, `TESTING_STRATEGY.md` (`TEST-001`, `TEST-006`).

### `ADR-006` — Standar Kesiapan Produksi, Backup Mandiri Skema & 8 CI Quality Gates
* **Status:** `APPROVED` (30 November 2026)
* **Keputusan:** Menerapkan 8 *automated quality gates* wajib di branch `main` (termasuk Gitleaks dan uji RLS pada *ephemeral PostgreSQL 16 container*), migrasi pola *expand-and-contract*, backup logis terisolasi (`pg_dump --schema=lokaajar`), Sentry *PII-redacted*, `/api/health` (`live` & `ready`), serta kriteria kelayakan rilis bertingkat (`PR-101`–`PR-304`).
* **Rasional:** Memastikan LokaAjar memiliki kualitas operasional *production-grade* sejak rilis portofolio pertama sekaligus jalur pemulihan bencana mandiri tanpa memengaruhi proyek lain di Supabase.
* **Dampak Dokumen:** `TESTING_STRATEGY.md`, `CI_CD_DEPLOYMENT.md`, `PRODUCTION_READINESS.md`, `AGENT_RULES.md`.

---

## 4. Keputusan Terbuka (*Open Decisions* — Pra-Komersialisasi / Phase 2)

Item berikut **tidak menghalangi** pengerjaan Phase 1 MVP (`M0`–`M7`), namun wajib diputuskan sebelum membuka layanan komersial berbayar untuk sekolah publik:

| ID | Keputusan Terbuka | Status | Kapan Harus Diputuskan | Ketergantungan |
| :--- | :--- | :---: | :--- | :--- |
| **`OPEN-001`** | **Pendaftaran Resmi Merek `LokaAjar` (DJKI) & Pembelian Domain `lokaajar.id`** | `OPEN` | Sebelum rilis komersial publik | Pemeriksaan kelas merek DJKI (Kelas 9 & 42). |
| **`OPEN-002`** | **Migrasi ke Database Terdedikasi Region Jakarta (`asia-southeast2`)** | `OPEN` | Sebelum *onboarding* sekolah negeri/publik (`PR-201`) | Kebutuhan residensi data & PITR RPO ≤ 5 menit (UU PDP / PP 33/2026). |
| **`OPEN-003`** | **Peninjauan Hukum Formal Dokumen ToS, Kebijakan Privasi & *School DPA*** | `OPEN` | Sebelum rilis komersial pasca 16 Jan 2027 (`PR-304`) | Konsultasi hukum atas kepatuhan PP No. 33/2026 & PP TUNAS. |
| **`OPEN-004`** | **Validasi Lapangan Format Kolom Impor e-Rapor & Harga Paket** | `OPEN` | Saat pilot dengan 3–5 sekolah/bimbel | Wawancara Wakasek Kurikulum / Operator Dapodik (`research_1.md` §14). |
| **`OPEN-005`** | **Pemilihan Gateway Pembayaran Produksi (Xendit vs Midtrans) & Jalur PKP/SIPLah** | `OPEN` | Phase 2 komersialisasi (`PR-204`) | Legalitas badan usaha (PT/CV) & syarat penyedia SIPLah. |
| **`OPEN-006`** | **Evaluasi *Android Companion Kiosk Wrapper* untuk PTS/PAS Berisiko Tinggi** | `OPEN` | Pasca evaluasi pilot Phase 1 | Masukan sekolah pilot terkait kecukupan mode ketat browser vs *Floating Apps*. |

---

## 5. Indeks Ringkas Baseline Dokumentasi Proyek (13 Dokumen)

| No | Dokumen | Versi | Status | Peran Utama |
| :-: | :--- | :---: | :---: | :--- |
| 1 | `PROJECT_BRIEF.md` | 0.2.0 | `APPROVED` | Visi, identitas **LokaAjar**, ruang lingkup MVP, dan strategi Supabase bersama. |
| 2 | `PRD.md` | 0.1.0 | `APPROVED` | Matriks RBAC, `FR-001`–`FR-016`, `NFR-001`–`NFR-008`, dan aturan bisnis. |
| 3 | `DESIGN.md` | 0.3.0 | `APPROVED` | Sistem desain *Editorial Academic Clarity* (`PDR-003`), token WCAG 2.1 AA, dan 13 layar (`SCR-01`–`SCR-13`). |
| 4 | `ARCHITECTURE.md` | 0.1.1 | `APPROVED` | Modular monolith 11 domain, 5 lapis isolasi Supabase, alur offline & Realtime. |
| 5 | `DATABASE_SCHEMA.md` | 0.1.0 | `APPROVED` | 33 entitas di skema `lokaajar`, `FORCE RLS`, indeks, migrasi & *system seed*. |
| 6 | `SECURITY_PRIVACY.md` | 0.1.0 | `APPROVED` | Kontrol `SEC-001`–`SEC-007`, *threat model* ujian, *zero PII* AI, dan UU PDP / PP 33/2026. |
| 7 | `API_CONTRACTS.md` | 0.1.0 | `APPROVED` | Kontrak `/api/v1/*`, protokol *IndexedDB sync*, dan kanal `lokaajar:game:{sessionId}`. |
| 8 | `TESTING_STRATEGY.md` | 0.1.0 | `APPROVED` | Piramida uji & 8 suite wajib (`TEST-001`–`TEST-008`) termasuk *load test* k6. |
| 9 | `CI_CD_DEPLOYMENT.md` | 0.1.0 | `APPROVED` | Gitleaks, 8 *CI quality gates*, isolasi env, dan gerbang migrasi skema `lokaajar`. |
| 10 | `PRODUCTION_READINESS.md` | 0.1.0 | `APPROVED` | Sentry PII-redacted, backup/restore mandiri, *runbook rollback/UU PDP*, dan `PR-101`–`PR-304`. |
| 11 | `IMPLEMENTATION_PLAN.md` | 0.1.0 | `APPROVED` | Peta jalan bertahap `M0`–`M7`, struktur direktori, dan *Definition of Done*. |
| 12 | `AGENT_RULES.md` | 0.1.0 | `APPROVED` | Pagar pengaman AI coding agent, gerbang otorisasi, dan format laporan *handoff*. |
| 13 | `DECISIONS.md` | 0.2.0 | `APPROVED` | Log terpusat `PDR-001`–`PDR-006` (`PDR-006` *superseded* oleh `PDR-003`), `ADR-001`–`ADR-006`, dan `OPEN-001`–`OPEN-006`. |