# ARCHITECTURE.md — Arsitektur Sistem & Topologi Infrastruktur: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.1  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Prinsip Arsitektur

Dokumen ini menetapkan arsitektur perangkat lunak, batas modul domain, strategi koeksistensi pada instance **Supabase bersama (*shared Supabase instance*)**, integrasi pihak ketiga/AI, serta topologi infrastruktur untuk **LokaAjar Phase 1 MVP**.

### Prinsip Arsitektur Inti
1. **Modular Monolith di Atas Next.js App Router:** Seluruh antarmuka web dan API backend berada dalam satu repositori terstruktur dengan batas modul domain yang tegas—meminimalkan beban operasional sekaligus memudahkan pemisahan layanan di masa depan jika skala meningkat.
2. **Pemisahan Jalur Ujian vs. Permainan (*Exam–Game Traffic Decoupling*):** Ujian online (`FR-010`–`FR-013`) menggunakan **HTTP Batching & Heartbeat ber-jitter + `IndexedDB`** agar tahan putus sinyal dan tidak menghabiskan kuota koneksi WebSocket. **Supabase Realtime** digunakan khusus untuk 3 mode permainan kelas (`FR-016`).
3. **Koeksistensi Aman pada Supabase Bersama (`NFR-004`):** LokaAjar beroperasi sepenuhnya di dalam skema PostgreSQL, bucket Storage, dan *namespace* kanal Realtime yang terisolasi—**dilarang menyentuh** skema `public`, tabel `auth.users` bawaan Supabase, atau aset proyek lain pada instance yang sama.
4. **Deterministik untuk Evaluasi & Kuota, *Human-in-the-Loop* untuk AI:** Perhitungan skor objektif, statistik psikometri CTT (`FR-014`), alokasi JP Prota/Promes (`FR-006`), dan pemotongan kuota AI (`FR-005`) dijalankan 100% deterministik di backend. LLM hanya digunakan sebagai penghasil draf terstruktur tanpa akses ke PII siswa (`NFR-005`).
5. **Kesiapan Produksi Sejak Hari Pertama (`NFR-008`):** Keamanan multi-tenant (RLS + validasi server), *rate limiting*, observabilitas terstruktur, dan pemisahan konfigurasi lingkungan menjadi bagian inti arsitektur, bukan tambahan belakangan.

---

## 2. Diagram Arsitektur Tingkat Tinggi (*System Context & Container Topology*)

~~~text
+---------------------------------------------------------------------------------+
|                              LAPISAN KLIEN (BROWSER)                            |
|                                                                                 |
|  [Browser Desktop/Tablet Staf]                [Browser Mobile Siswa]            |
|  Admin / Guru / Pengawas                      Tanpa Akun & Tanpa Instalasi      |
|  - Workspace 4 Pilar (Next.js RSC/Client)     - Runner Ujian Ultra-Ringan       |
|  - TanStack Query (Polling Pantau 10 dtk)     - IndexedDB (Dexie.js Offline)    |
|  - Layar Proyektor Game (Realtime Host)       - Anti-Cheat Monitor (3-Strike)   |
|                                               - Kontroler 3 Game (Realtime)     |
+--------------------+---------------------------------------+--------------------+
                     | HTTPS (TLS 1.3)                       | HTTPS + WSS (Game)
                     v                                       v
+---------------------------------------------------------------------------------+
|                   APLIKASI FULL-STACK (VERCEL / NEXT.JS APP ROUTER)             |
|                                                                                 |
|  +---------------------------------------------------------------------------+  |
|  | Security Edge Layer: HTTPS/HSTS, CSP, Rate Limiting, Request-ID, Auth     |  |
|  | - Better Auth Middleware (Staf: 1 Email Multi-Role)                       |  |
|  | - Exam Session JWT Verifier (Siswa: Scoped HttpOnly Cookie + Device Bind) |  |
|  +---------------------------------------------------------------------------+  |
|                                                                                 |
|  +--------------------------- MODUL DOMAIN BACKEND --------------------------+  |
|  | [1] Identity & Tenant   [2] Curriculum & Docs   [3] Question Bank         |  |
|  | [4] Exam & Proctor      [5] Psychometrics CTT   [6] Gradebook & e-Rapor   |  |
|  | [7] Classroom Games     [8] Billing & Quota     [9] Document Export       |  |
|  | [10] AI Gateway (PII-Scrubbing Adapter)         [11] Health & Telemetry   |  |
|  +-----------------------------------+---------------------------------------+  |
+--------------------------------------|------------------------------------------+
                                       |
         +-----------------------------+-----------------------------+
         | Drizzle ORM (Supavisor Pool)| HTTPS (Server-to-Server)    | HTTPS
         v                             v                             v
+-------------------------+   +-------------------+   +---------------------------+
| SUPABASE EXISTING       |   | AI LLM PROVIDERS  |   | LAYANAN PENDUKUNG         |
| (Shared Instance)       |   | (Provider-Agnostic|   |                           |
|                         |   |  via Vercel AI SDK|   | - Payment Adapter         |
| [PostgreSQL]            |   |  + PII Scrubbing) |   |   (Xendit/Midtrans Sandbox|
|  |-- public (UNTOUCHED) |   |  - Gemini Flash   |   |    / Mode Simulasi Demo)  |
|  |-- auth   (UNTOUCHED) |   |  - Claude Haiku   |   | - Email Provider (Resend) |
|  |-- lokaajar (ISOLATED)|   |  *(0 PII Siswa)*  |   | - Sentry (PII-Redacted)   |
|      |-- RLS tenant_id  |   +-------------------+   +---------------------------+
|      |-- Better Auth    |
|      |-- Migrasi Sendiri|
|                         |
| [Supabase Realtime]     |
|  |-- lokaajar:game:*    |
|                         |
| [Supabase Storage]      |
|  |-- bucket:            |
|      lokaajar-files     |
+-------------------------+
~~~

---

## 3. Arsitektur Koeksistensi Supabase Bersama (*Shared Supabase Coexistence*)

Karena instance Supabase yang digunakan sudah aktif menampung proyek lain (`Approved Decision`, `NFR-004`), LokaAjar menerapkan **5 Lapisan Isolasi Antar-Proyek**:

1. **Isolasi Skema PostgreSQL yang Dapat Dikonfigurasi (`DB_SCHEMA`):**
   * Seluruh tabel, tipe `enum`, indeks, fungsi, dan kebijakan RLS milik LokaAjar berada di dalam **Custom PostgreSQL Schema** bernama `lokaajar` (dapat diubah melalui variabel lingkungan `DB_SCHEMA`, default `lokaajar`) menggunakan primitif `pgSchema` pada Drizzle ORM.
   * **Tabel Pelacak Migrasi Terisolasi:** Tabel histori migrasi Drizzle dikonfigurasi secara eksplisit untuk disimpan di dalam skema `lokaajar` (bukan di skema `drizzle` global atau `public`), sehingga proses migrasi LokaAjar tidak pernah membaca atau mengganggu histori migrasi proyek lain.
   * **Opsi Cadangan (*Fallback Strategy*):** Jika pada lingkungan tertentu pembuatan skema kustom dibatasi, konfigurasi lapisan skema dapat dialihkan ke mode *table prefix* (`lokaajar_*`) melalui lapisan abstraksi nama tabel, dengan prioritas utama tetap **Custom Schema `lokaajar`**.
2. **Isolasi Autentikasi (Tanpa Berbagi `auth.users` Supabase):**
   * Seluruh tabel autentikasi **Better Auth** (`auth_users`, `auth_sessions`, `auth_accounts`, `auth_verifications`) disimpan di dalam skema `lokaajar`.
   * Manfaat: Email yang sama dapat terdaftar di LokaAjar dan di proyek portofolio lain pada instance Supabase yang sama tanpa benturan *unique constraint*, serta mendukung *role switching* 1 email multi-peran secara native (`FR-002`).
3. **Isolasi Akses & Koneksi (*Supavisor Pooling*):**
   * Runtime aplikasi menggunakan **Supavisor Transaction Pooler** (port `6543`, *prepared statements* dinonaktifkan sesuai praktik standar PgBouncer/Supavisor) agar ratusan *heartbeat* ujian tidak menghabiskan batas koneksi langsung PostgreSQL.
   * Migrasi skema dijalankan melalui koneksi **Session/Direct** terpisah (port `5432`) dengan kredensial khusus migrasi yang tidak dipakai pada runtime aplikasi (`OPS-003`).
4. **Isolasi Penyimpanan Berkas (*Supabase Storage*):**
   * Menggunakan bucket privat terdedikasi bernama **`lokaajar-files`** (dikonfigurasi via `SUPABASE_STORAGE_BUCKET`), dengan struktur path internal `tenants/{tenant_id}/{category}/{file_id}` dan akses eksklusif via *short-lived Signed URLs* dari backend.
5. **Isolasi Kanal Real-Time (*Supabase Realtime*):**
   * Seluruh kanal Broadcast & Presence untuk 3 mode game kelas wajib memakai awalan *namespace* **`lokaajar:game:{sessionId}`**, menghindari tabrakan topik dengan proyek lain.
6. **Aturan Larangan Keras (*Hard Boundaries*):**
   * Dilarang menjalankan perintah *reset database* global (`supabase db reset` / `DROP SCHEMA public`) terhadap instance bersama.
   * Skrip *seed* dan pembersihan data uji (*cleanup*) wajib membatasi cakupan operasi hanya pada skema `lokaajar`.

---

## 4. Batas Modul Domain (*Modular Domain Boundaries*)

Basis kode diorganisasi berdasarkan batas domain fungsional yang jelas agar setiap modul memiliki tanggung jawab tunggal dan mudah diuji secara terisolasi:

| No | Modul Domain | Tanggung Jawab Inti | Referensi FR/NFR | Dependensi Utama |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **`identity-tenant`** | Registrasi sekolah, konfigurasi tenant/kop surat, Better Auth (1 email multi-peran), konteks `tenant_id` aktif, impor massal siswa/kelas. | `FR-001`, `FR-002`, `FR-003`, `SEC-001` | Database (`lokaajar`), Storage |
| 2 | **`curriculum-admin`** | Basis data CP & 8 Dimensi Profil Lulusan (Permendikdasmen 13/2025), kalkulasi JP deterministik, penyusunan & penyuntingan Prota/Promes/ATP/RPM/LKPD, *Pustaka Bersama*. | `FR-004`, `FR-006`, `FR-008` | `identity-tenant`, `ai-gateway`, `billing-quota` |
| 3 | **`question-bank`** | CRUD 4 tipe soal (PG, Isian Singkat, Menjodohkan, Esai), metadata topik/kesulitan, parser & validator impor `.xlsx`/`.docx` (0 kuota AI), draf soal AI. | `FR-009` | `identity-tenant`, `ai-gateway`, Storage |
| 4 | **`exam-engine`** | Konfigurasi paket ujian, orkestrasi ruang/token/pengawas PTS-PAS, penerbitan *Exam Session JWT*, *1-device binding*, *server-authoritative timer*, endpoint *batch upsert* idempoten, state machine *3-strike lock*, dan layar pantau pengawas. | `FR-010`, `FR-011`, `FR-012`, `FR-013`, `NFR-002`, `NFR-003` | `question-bank`, `identity-tenant` |
| 5 | **`psychometrics-ctt`** | Mesin penilaian otomatis (PG, Isian, Menjodohkan), pencatatan skor esai manual, perhitungan deterministik CTT ($P$, $D$, pengecoh, KR-20/Alpha, guardrail $N<15$), rekomendasi butir, dan pengelompokan remedial/pengayaan KKTP. | `FR-014` | `exam-engine`, `question-bank` |
| 6 | **`gradebook-erapor`** | Buku Nilai per Kelas × Mapel × Semester, aksi *"Ambil dari Ujian Online"*, presensi ringan, dan pemetaan kolom ekspor Excel format **e-Rapor**. | `FR-015` | `psychometrics-ctt`, `identity-tenant` |
| 7 | **`classroom-games`** | Manajemen sesi 3 mode game (`Kuis Serentak`, `Tarik Tambang Tim`, `Tantangan Kelas`), mode PR tanpa proyektor, penerbitan token peserta game, sinkronisasi state *Supabase Realtime*, dan rekap soal tersulit. | `FR-016` | `question-bank`, Supabase Realtime |
| 8 | **`ai-gateway`** | Adapter *provider-agnostic* (Vercel AI SDK), *PII Scrubbing* ketat sebelum panggilan keluar, *prompt template* terstruktur (JSON Schema/Zod), *timeout*, dan *retry* terkendali. | `FR-006`, `FR-009`, `NFR-005`, `NFR-007` | External LLM APIs, `billing-quota` |
| 9 | **`document-export`** | Generator `.docx` (Word), `.xlsx` (e-Rapor, Rekap Nilai, Template Impor), dan `.pdf` berkop sekolah (Dokumen Kurikulum, Analisis CTT, Remedial KKTP, *Berita Acara* PTS/PAS, Invoice/Kwitansi). | `FR-005`, `FR-007`, `FR-013`, `FR-014`, `FR-015` | `curriculum-admin`, `psychometrics-ctt`, `gradebook-erapor`, Storage |
| 10 | **`billing-quota`** | Manajemen tier paket, penegakan batas guru/serentak, pemotongan & pengembalian (*rollback*) atomik unit AI, top-up +100 AI, adapter pembayaran (Sandbox VA/QRIS + Simulasi Demo). | `FR-005` | `identity-tenant`, Payment Adapter |
| 11 | **`observability-health`** | Endpoint `/api/health` (*liveness* & *readiness* skema `lokaajar`), *structured JSON logger* dengan `request_id` dan *PII redaction*, serta integrasi Sentry. | `NFR-008`, `OPS-005` | Database (`lokaajar`), Sentry |

---

## 5. Keputusan Tech Stack Final & Analisis Trade-Off (`APPROVED`)

Seluruh pilihan di bawah konsisten dengan `PROJECT_BRIEF.md` v0.2.0 (`APPROVED`):

| Lapisan | Teknologi Final | Alasan Pemilihan | Trade-Off & Strategi Mitigasi |
| :--- | :--- | :--- | :--- |
| **Framework Full-Stack** | Next.js (App Router) + TypeScript | Menyatukan RSC, UI interaktif, dan API backend dalam 1 proyek ber-tipe aman (*end-to-end type safety*). | Fungsi serverless memiliki batas *execution timeout* (mis. 10–60 dtk). **Mitigasi:** Operasi berat (AI streaming & ekspor PDF) dibuat *streaming* atau dioptimasi agar selesai <15 dtk. |
| **UI & State Klien** | Tailwind CSS v4 + shadcn/ui + TanStack Query v5 + React Hook Form + Zod | Ringan untuk perangkat siswa, aksesibel (WCAG 2.1 AA), *polling* layar pantau pengawas stabil dengan TanStack Query. | Perlu disiplin ukuran bundel pada halaman runner siswa (`NFR-001`). **Mitigasi:** Pisahkan *route group* siswa `(student)` agar tidak memuat komponen editor/tabel milik guru. |
| **Database & ORM** | Supabase PostgreSQL (Existing Instance) + Supavisor + Drizzle ORM (`pgSchema`) | Memanfaatkan instance aktif secara efisien dengan isolasi penuh di skema `lokaajar`, dukungan native PostgreSQL RLS, dan migrasi ringan. | Berbagi kapasitas IOPS/koneksi dengan proyek lain di instance yang sama. **Mitigasi:** Gunakan Supavisor Transaction Pooling, *HTTP batching* ber-jitter untuk ujian, dan *index* ketat pada `(tenant_id, ...)`. |
| **Autentikasi** | Better Auth (di skema `lokaajar`) + Scoped Exam Session JWT (`HttpOnly`) | Bebas benturan dengan `auth.users` proyek lain; mendukung 1 email multi-peran; siswa tetap tanpa akun permanen. | Mengelola rotasi sesi dan tanda tangan JWT sendiri untuk siswa. **Mitigasi:** Gunakan rahasia terpisah (`EXAM_JWT_SECRET`), durasi kedaluwarsa pendek sesuai durasi ujian + jendela tenggang. |
| **Offline Storage Siswa** | IndexedDB via Dexie.js | Tahan *refresh* halaman, *crash* tab browser, dan pemutusan sinyal lama dibanding `localStorage` (kapasitas lebih besar & asinkron). | Beberapa browser mode penyamaran (*Incognito*) membatasi kuota IndexedDB. **Mitigasi:** Deteksi ketersediaan IndexedDB saat layar pra-ujian (`SCR-12`) dengan *fallback* sementara di memori + peringatan ke siswa. |
| **Real-Time Game** | Supabase Realtime (Broadcast & Presence, namespace `lokaajar:game:*`) | Tanpa biaya/infrastruktur tambahan (tidak butuh Redis/Cloudflare DO terpisah); latensi rendah untuk ruang kelas 30–60 siswa. | Kuota koneksi serentak mengikuti paket Supabase (200 di Free / 500+ di Pro). **Mitigasi:** Hanya dipakai untuk 3 mode game (bukan ujian), dan klien wajib *unsubscribe* otomatis saat sesi game berakhir. |
| **Penyimpanan Berkas** | Supabase Storage (Bucket privat `lokaajar-files`) | Terintegrasi dengan instance aktif; mendukung *signed URLs* dengan masa berlaku singkat. | Batas penyimpanan paket bersama. **Mitigasi:** Batasi ukuran unggahan (kop surat ≤2 MB, gambar soal ≤1 MB) dan hapus berkas ekspor sementara secara berkala. |
| **AI SDK & Model** | Vercel AI SDK + *Internal PII-Scrubbing Adapter* (default: Gemini Flash-Lite / Claude Haiku via env) | *Provider-agnostic* menghadapi perubahan harga API (seperti kenaikan tarif Jan 2027); validasi *structured output* langsung dengan Zod. | Perbedaan format/latensi antar penyedia LLM. **Mitigasi:** Seluruh modul domain hanya memanggil antarmuka internal `ai-gateway`, bukan SDK vendor secara langsung. |
| **Ekspor Dokumen** | `docx`, ExcelJS/SheetJS, dan generator PDF (React-PDF / `pdfmake`) | Mendukung keluaran `.docx` siap edit, `.xlsx` kompatibel e-Rapor, dan `.pdf` berkop sekolah. | Rendering PDF headless (Puppeteer/Playwright) terlalu berat untuk serverless standar. **Mitigasi:** Gunakan pustaka PDF murni JS/Node ringan (`@react-pdf/renderer` atau `pdfmake`) di serverless agar cepat (<3 dtk) dan rendah memori. |

---

## 6. Arsitektur Alur Kritis (*Critical Runtime Flows*)

### 6.1 Alur Ujian Offline-Resilient & *Jittered HTTP Batch Sync* (`FR-010`, `FR-011`, `NFR-002`, `NFR-003`)
1. **Inisialisasi Sesi Siswa:** Siswa memindai QR / memasukkan Kode Sesi + PIN + memilih nama dari daftar kelas → Backend memverifikasi kuota serentak & status *1-device binding* → menerbitkan `HttpOnly` Cookie berisi *Exam Session JWT* serta mengirimkan paket soal (yang sudah diacak per siswa beserta `server_time_utc` dan `server_ends_at`) untuk disimpan ke **IndexedDB**.
2. **Penjawab & Penyimpanan Lokal:** Setiap klik jawaban langsung memperbarui catatan di `IndexedDB` dengan penanda `dirty = true` dan `client_seq` monotonik.
3. **Sinkronisasi Berkala (*Jittered Heartbeat*):** Setiap `10 + random(0..5)` detik (serta segera saat event `window.online` aktif), klien mengirim 1 permintaan HTTP `POST` (*batch upsert*) berisi hanya jawaban berstatus `dirty = true`, *log* pelanggaran lokal yang belum terkirim, dan status sinyal.
4. **Idempotensi & Penegakan Waktu Server:** Backend membandingkan `server_now_utc` terhadap `server_ends_at + grace_window_sec` (default 30 dtk):
   * Jika masih dalam batas → lakukan *upsert* berdasarkan `(attempt_id, session_question_id)` hanya jika `client_seq` lebih baru dari yang tersimpan → kembalikan status sesi terbaru (termasuk apakah guru menekan `Buka Kunci` atau menambah waktu darurat).
   * Jika melewati batas *grace window* → tolak pembaruan jawaban secara deterministik dengan kode `LATE_CUTOFF`.

### 6.2 State Machine Pengawasan Ketat (*3-Strike Lock*, `FR-012`)

~~~text
[NOT_STARTED] --(Mulai Ujian)--> [IN_PROGRESS]
                                    |  ^
     (Keluar halaman ke-1 / ke-2)   |  | (Lanjutkan / Kembali ke halaman)
                                    v  |
                   [IN_PROGRESS · strike_count 1..2]
                   (Tercatat di exam_proctor_logs + durasi detik)
                                    |
                 (Keluar halaman >= batas, default 3x)
                                    v
                                 [LOCKED] --(Guru klik "Buka Kunci")--> [IN_PROGRESS]
                                    |                                   (Strike reset / dicatat di audit)
                 (Guru klik "Kumpulkan Paksa"                           |
                  ATAU waktu + grace habis)                             | (Siswa klik "Kumpulkan"
                                    v                                   |  ATAU waktu habis)
                                [SUBMITTED] <---------------------------+
~~~

* **Pemulihan Perangkat (*Reset Perangkat*):** Jika ponsel siswa mati/rusak, Pengawas menekan `Reset Perangkat` → backend membatalkan `device_token` lama dan mengizinkan siswa masuk kembali di perangkat baru; seluruh jawaban terakhir yang sudah tersinkron di server otomatis dimuat ulang.

### 6.3 Alur Permainan Kelas Real-Time (`FR-016`)
* **Mode Live Proyektor (3 Mode):**
  1. Guru membuka lobby → Backend membuat sesi game dan menerbitkan kanal Supabase Realtime `lokaajar:game:{sessionId}`.
  2. Siswa bergabung via QR/Kode → masuk ke *Presence* kanal dan menerima nomor tim (untuk *Tarik Tambang Tim*) atau status target bersama (untuk *Tantangan Kelas*).
  3. **Otoritas State:** Transisi ronde/soal dikendalikan dari host/backend; pengiriman jawaban siswa divalidasi melalui endpoint backend (mencegah manipulasi skor di klien), lalu backend/host menyiarkan *state delta* ringkas (posisi tali rata-rata tim, sisa HP bos, papan skor) via *Broadcast* ke seluruh klien.
* **Mode Tanpa Proyektor / PR (`Kuis Serentak` & Layar Terbagi):** Berjalan murni di atas HTTP standar tanpa memerlukan koneksi Realtime aktif, sehingga aman untuk sekolah dengan keterbatasan proyektor atau bandwidth.

### 6.4 Alur *AI Gateway* (*PII Scrubbing*, Routing & Kuota Atomik, `FR-005`, `FR-006`, `NFR-005`, `NFR-007`)
1. **Validasi & Reservasi Kuota:** Sebelum memanggil LLM, `billing-quota` memverifikasi sisa unit AI tenant dan melakukan reservasi atomik (`1 unit AI`) di dalam transaksi database.
2. **PII Scrubbing & Penyusunan Prompt:** `ai-gateway` memvalidasi bahwa *payload* hanya berisi metadata kurikulum (Mapel, Fase, CP resmi, Topik, Minggu Efektif, Fasilitas Kelas) dan menerapkan filter pembersih pola PII (email, nomor telepon, NIK/NISN) sebagai lapisan pengaman kedua.
3. **Pemanggilan Provider-Agnostic:** Vercel AI SDK memanggil model aktif (dikonfigurasi lewat `AI_PROVIDER` dan `AI_MODEL`, mis. Gemini Flash-Lite atau Claude Haiku) dengan skema keluaran terstruktur (Zod) dan *timeout* terkontrol.
4. **Konfirmasi atau Rollback:** Jika berhasil, hasil disimpan sebagai draf AI (`is_ai_draft = true` pada dokumen kurikulum / `source = AI_DRAFT` pada soal; wajib ditinjau guru) dan pemotongan kuota difinalisasi; jika gagal/*timeout*, transaksi `billing-quota` otomatis mengembalikan `1 unit AI` (*compensating rollback*).

---

## 7. Topologi Infrastruktur, Jaringan & Jalur Skalabilitas

### 7.1 Topologi Tahap 1 — Portofolio & Pilot Awal (*MVP Deployment*)
* **Compute & Edge CDN:** **Vercel** (Next.js App Router, HTTPS/TLS otomatis, *Edge caching* untuk aset statis, *Preview Deployments* per Pull Request).
* **Database, Realtime & Storage:** **Existing Supabase Project** (Skema `lokaajar` via Supavisor Pooling, bucket `lokaajar-files`, kanal `lokaajar:game:*`).
* **Pemisahan Lingkungan (`OPS-002`):**
  * `development`: Skema `lokaajar_dev` (atau PostgreSQL lokal via Docker) — terisolasi penuh dari produksi.
  * `staging / preview`: Skema `lokaajar_staging` (opsional) atau database uji terpisah; dilarang keras memakai data produksi.
  * `production`: Skema `lokaajar` pada Supabase aktif, bebas data *dummy* (`OPS-004`).

### 7.2 Jalur Skalabilitas — Tahap 2 (*Komersialisasi Sekolah Publik*)
Jika LokaAjar suatu saat ditingkatkan dari proyek portofolio menjadi layanan komersial penuh bagi puluhan/ratusan sekolah:
1. **Migrasi ke Instance Supabase / Cloud SQL Khusus Region Jakarta (`asia-southeast2`):** Memindahkan skema `lokaajar` secara utuh (via `pg_dump --schema=lokaajar`) ke database terdedikasi di Indonesia guna memenuhi ekspektasi residensi data sekolah negeri dan **UU PDP / PP No. 33 Tahun 2026** tanpa mengubah kode aplikasi.
2. **Dedicated Queue & Worker:** Memisahkan generator PDF massal (mis. 500 Kartu Peserta PTS/PAS sekaligus) ke antrean *background job* jika volume meningkat.
3. **Peningkatan Batas Realtime:** Menaikkan tier Supabase atau memindahkan modul `classroom-games` ke Cloudflare Durable Objects jika jumlah ruang game aktif serentak melebihi batas paket Supabase.

---

## 8. Matriks Keterlacakan Arsitektur (*Traceability Matrix*)

| Komponen Arsitektur | Kebutuhan yang Dipenuhi | Dokumen Detail Lanjutan |
| :--- | :--- | :--- |
| Isolasi Skema `lokaajar` + Migrasi Terpisah | `NFR-004`, Koeksistensi Supabase | `DATABASE_SCHEMA.md`, `CI_CD_DEPLOYMENT.md` |
| Better Auth (`lokaajar`) + Exam Session JWT + RLS | `FR-001`, `FR-002`, `FR-010`, `NFR-005`, `SEC-001`–`SEC-003` | `SECURITY_PRIVACY.md`, `DATABASE_SCHEMA.md` |
| `IndexedDB` + Jittered HTTP Batch Sync + 3-Strike State Machine | `FR-011`, `FR-012`, `NFR-002`, `NFR-003` | `API_CONTRACTS.md`, `TESTING_STRATEGY.md` |
| Mesin Psikometri CTT Deterministik (`psychometrics-ctt`) | `FR-014` | `API_CONTRACTS.md`, `TESTING_STRATEGY.md` |
| Supabase Realtime (`lokaajar:game:*`) | `FR-016` | `API_CONTRACTS.md` |
| `ai-gateway` (Provider-Agnostic + PII Scrubbing + Quota Rollback) | `FR-005`, `FR-006`, `FR-009`, `NFR-005`, `NFR-007` | `SECURITY_PRIVACY.md`, `API_CONTRACTS.md` |
| `/api/health`, Structured JSON Logs, Sentry PII-Redacted | `NFR-008`, `OPS-005` | `PRODUCTION_READINESS.md` |