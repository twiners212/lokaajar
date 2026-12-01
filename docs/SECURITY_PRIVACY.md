# SECURITY_PRIVACY.md — Arsitektur Keamanan, Model Ancaman & Kepatuhan Privasi: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`), `DATABASE_SCHEMA.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Prinsip Keamanan

Dokumen ini menetapkan kontrol keamanan (`SEC-001`–`SEC-007`), model ancaman (*threat model*) untuk sistem ujian berbasis browser, perlindungan koeksistensi **Supabase bersama**, tata kelola privasi AI, serta rancangan kepatuhan terhadap regulasi pelindungan data Indonesia (**UU PDP No. 27/2022**, **PP No. 33 Tahun 2026**, dan **PP No. 17 Tahun 2025 / PP TUNAS**) untuk **LokaAjar Phase 1 MVP**.

### Prinsip Keamanan Inti
1. **Fail-Closed Multi-Tenancy:** Setiap akses data bertenant wajib gagal secara tertutup (*fail-closed*) apabila konteks `tenant_id` tidak valid atau tidak terpasang, baik di lapisan aplikasi maupun PostgreSQL RLS.
2. **Data Minimization untuk Anak:** Siswa tidak dibuatkan akun permanen, tidak diminta email/nomor telepon, dan tidak pernah dikenai pelacakan iklan atau *behavioral profiling*.
3. **Defense-in-Depth:** Tidak pernah mengandalkan satu lapisan pengaman saja (mis. validasi klien selalu diverifikasi ulang di server; isolasi aplikasi selalu diperkuat oleh RLS database).
4. **Transparansi Batas Teknis:** Kapabilitas pengawasan ketat browser dikomunikasikan secara jujur sebagai pencegah dan pencatat aktivitas halaman, bukan *OS-level kiosk*.

---

## 2. Autentikasi, Manajemen Sesi & RBAC (`SEC-001`)

### 2.1 Autentikasi Staf Sekolah (`SCHOOL_ADMIN`, `TEACHER`, `PROCTOR`)
* **Mesin Autentikasi Terisolasi:** Menggunakan **Better Auth** dengan seluruh tabel (`auth_users`, `auth_sessions`, `auth_accounts`, `auth_verifications`) tersimpan di skema `lokaajar`—terpisah total dari `auth.users` bawaan Supabase untuk mencegah kebocoran atau benturan akun lintas proyek (`NFR-004`).
* **Keamanan Kata Sandi:** Hashing menggunakan **Argon2id** atau **scrypt** ber-salt per pengguna; kebijakan minimal 8 karakter dengan pemeriksaan kata sandi lemah/umum; token verifikasi email & reset kata sandi disimpan dalam bentuk hash dan berlaku singkat (≤30 menit, sekali pakai).
* **Keamanan Cookie Sesi Staf:** Menggunakan cookie bertanda `HttpOnly`, `Secure` (wajib HTTPS di produksi), dan `SameSite=Lax`, dengan rotasi sesi otomatis saat eskalasi hak akses atau perubahan kata sandi.
* **Penegakan 1 Email Multi-Peran (*Role Switcher*, `FR-002`):**
  * Pergantian peran (`SCHOOL_ADMIN ↔ TEACHER ↔ PROCTOR`) dilakukan melalui endpoint server terautentikasi yang memverifikasi bahwa `roles` pengguna pada `tenant_memberships` memang mencakup peran tujuan dan berstatus `is_active = true`.
  * Jika keanggotaan seorang guru dinonaktifkan oleh Admin (`is_active = false`), permintaan berikutnya segera ditolak dengan `HTTP 403 (MEMBERSHIP_DEACTIVATED)` meskipun sesi cookie lama masih ada.
  * Peran `PROCTOR` divalidasi secara kontekstual per `exam_session_id` (Pengawas Ruang A dilarang keras mengakses peserta Ruang B, `FR-013`).

### 2.2 Autentikasi Sesi Siswa Tanpa Akun (`STUDENT`, `FR-010`)
* **Gerbang Masuk Terkendali:** Siswa masuk menggunakan `session_code` + `PIN` (disimpan sebagai hash di `exam_sessions.pin_hash`) + pencocokan identitas dari daftar siswa kelas terdaftar (`students`).
* **Scoped Short-Lived Exam Session JWT:**
  * Ditandatangani menggunakan rahasia terpisah (`EXAM_JWT_SECRET`, berbeda dari `BETTER_AUTH_SECRET`).
  * Disimpan dalam `HttpOnly`, `Secure`, `SameSite=Lax` cookie khusus jalur siswa.
  * *Payload* minimal (*least data*): `attempt_id`, `exam_session_id`, `tenant_id`, `device_token_hash`, `exp` (otomatis berakhir tepat pada `server_ends_at + grace_window_sec + buffer 5 menit`).
* **Pengikatan 1 Perangkat (*1-Device Session Binding*):**
  * Saat siswa memulai ujian, server menghasilkan `device_token` acak berentropi tinggi (256-bit) dan menyimpan hash-nya di `exam_attempts.device_token_hash`.
  * Permintaan sinkronisasi/pengumpulan dengan `device_token` berbeda ditolak (`HTTP 409 DEVICE_MISMATCH`) kecuali Guru/Pengawas secara eksplisit menekan **`Reset Perangkat`** (yang langsung membatalkan token perangkat lama dan dicatat di `exam_proctor_logs`).
* **Token Peserta Permainan Kelas (`Game Participant Token`, `FR-016`):**
  * Diterbitkan saat siswa bergabung via `POST /api/v1/games/join` sebagai *scoped short-lived JWT* yang ditandatangani dengan `EXAM_JWT_SECRET` (payload minimal: `game_session_id`, `participant_id`, `tenant_id`, dan `exp` sesuai durasi sesi atau `homework_deadline_at`), tanpa akun permanen dan tanpa PII siswa.

---

## 3. Isolasi Multi-Tenant & Koeksistensi Supabase Bersama (`SEC-002`)

### 3.1 Pertahanan Berlapis Multi-Tenant (Dalam Skema `lokaajar`)
1. **Lapisan 1 — Validasi Aplikasi:** Setiap *Route Handler* dan *Server Action* mengekstrak `tenant_id` hanya dari sesi terverifikasi di server (tidak pernah memercayai `tenant_id` yang dikirim dari body/query klien).
2. **Lapisan 2 — PostgreSQL `FORCE ROW LEVEL SECURITY`:** Setiap transaksi database menetapkan `SET LOCAL app.current_tenant_id = '<tenant_uuid>'`. Jika variabel sesi kosong atau tidak cocok, seluruh operasi `SELECT/INSERT/UPDATE/DELETE` otomatis mengembalikan 0 baris / ditolak (*fail-closed*).
3. **Lapisan 3 — Peran Database *Least Privilege* (`NOBYPASSRLS`):**
   * Peran koneksi runtime aplikasi (`DATABASE_URL`) hanya diberi hak akses pada skema `lokaajar`, **bukan** `superuser`, dan wajib memiliki atribut **`NOBYPASSRLS`** agar RLS tidak pernah bisa dilewati secara tidak sengaja.
   * Peran koneksi migrasi (`DATABASE_MIGRATION_URL`) dipisahkan dan hanya digunakan oleh pipeline CI/CD atau eksekusi migrasi terkontrol.

### 3.2 Isolasi Antar-Proyek pada Instance Supabase Bersama (`NFR-004`)
| Komponen Supabase | Batas Isolasi LokaAjar | Aturan Perlindungan Proyek Lain |
| :--- | :--- | :--- |
| **PostgreSQL** | Skema kustom `lokaajar` (atau `lokaajar_dev` / `lokaajar_staging`) | Nol hak akses ke skema `public` dan `auth`; tabel migrasi tersimpan di dalam skema `lokaajar`; larangan keras `db:reset` global. |
| **Supabase Storage** | Bucket privat `lokaajar-files` dengan struktur `tenants/{tenant_id}/{category}/{file_id}` | Bucket tidak disetel publik; seluruh akses gambar soal/kop surat/ekspor menggunakan **Signed URL berumur pendek (≤120 detik)** yang diterbitkan backend setelah cek `tenant_id`. |
| **Supabase Realtime** | Kanal ber-namespace `lokaajar:game:{sessionId}` | Hanya dipakai untuk 3 mode game; klien hanya menerima *state delta* publik permainan (tanpa PII atau kunci jawaban soal yang belum selesai). |

---

## 4. Model Ancaman & Mitigasi Anti-Curang Browser (`SEC-003`)

| No | Ancaman (*Threat*) | Dampak | Mitigasi Arsitektural & UX |
| :-: | :--- | :--- | :--- |
| 1 | **Manipulasi Jam Ponsel Siswa** (memundurkan jam sistem untuk menambah waktu ujian) | Integritas waktu ujian | *Timer* bersifat **server-authoritative** (`server_ends_at` UTC). Penilaian batas waktu dan *grace window* (30–60 dtk) diputuskan 100% menggunakan waktu server (`FR-010`, `FR-011`). |
| 2 | **Kebocoran Kunci Jawaban di Payload Klien** | Siswa mengintip *DevTools / Network tab* | Endpoint inisialisasi ujian hanya mengirim teks soal dan opsi acak; **`answer_key_json` dan `rubric_text` dilarang keras** dikirim ke klien siswa sebelum ujian berakhir dan diizinkan guru. |
| 3 | **Siswa Membuka 2 HP Bersamaan (*Joki / Berbagi Sesi*)** | Kecurangan identitas | *1-Device Session Binding* via `device_token_hash` pada cookie `HttpOnly` + satu upaya aktif per `(exam_session_id, student_id)`. |
| 4 | **Manipulasi Urutan / Duplikasi Paket Sync Offline** | Jawaban terbaru tertimpa jawaban lama | Setiap jawaban membawa `client_seq` monotonik; *upsert* database hanya menimpa jika `incoming.client_seq > existing.client_seq` dan status attempt masih `IN_PROGRESS`. |
| 5 | **Brute-Force Kode Sesi / PIN Ujian** | Pihak luar masuk ke sesi ujian sekolah | *Rate limiting* ketat per IP pada endpoint gabung ujian + `session_code` acak non-sekuensial + pencocokan nama siswa pada kelas terdaftar. |
| 6 | **Bypass Mode Ketat via *Android Floating Apps*** | Siswa membuka aplikasi mengambang di atas browser | Browser secara teknis tidak dapat memblokir *Floating Apps* di level OS. **Mitigasi:** Kombinasi *3-strike lock* (`visibilitychange`/`blur`), pengacakan soal & opsi per siswa, log durasi keluar halaman di layar pengawas, serta pengungkapan jujur batas mode browser di UI guru (`FR-012`). |
| 7 | **False-Positive Kunci akibat Notifikasi HP** | Siswa jujur terkunci di tengah ujian | Daftar periksa pra-ujian (*aktifkan Mode Jangan Ganggu*), *debounce* singkat (<1,5 dtk), pencatatan durasi keluar (detik), peringatan pada pelanggaran ke-1 & ke-2, serta tombol **`Buka Kunci`** satu klik tanpa kehilangan jawaban (`FR-012`). |
| 8 | **Manipulasi Skor pada 3 Mode Game Kelas** | Siswa mengirim skor palsu lewat WebSocket/Broadcast | Klien game tidak pernah mengirim angka skor; klien hanya mengirim ID jawaban ke endpoint backend yang memvalidasi kebenaran soal dan menyiarkan *state* resmi ke kanal `lokaajar:game:{sessionId}`. |

---

## 5. Keamanan Aplikasi, Input, Berkas & HTTP Headers (`SEC-004`)

### 5.1 Validasi Input & Pencegahan Injeksi / XSS
* **Validasi Skema Server-Side:** Seluruh *body*, *query parameter*, dan *route parameter* API wajib divalidasi dengan skema **Zod** sebelum menyentuh logika bisnis atau database.
* **Pencegahan SQL Injection:** Seluruh kueri database menggunakan *parameterized queries* Drizzle ORM; dilarang melakukan konkatenasi string SQL mentah.
* **Pencegahan XSS pada Soal & Dokumen Kurikulum:** Konten teks kaya (`stem_html` soal, editor Modul Ajar/RPM, hasil impor Word/Excel) wajib melewati sanitasi HTML ketat (*allowlist* tag pemformatan dasar saja; menghapus `<script>`, `<iframe>`, event handler `on*`, dan skema `javascript:`) sebelum disimpan dan sebelum dirender.

### 5.2 Keamanan Unggahan Berkas & Impor Excel/Word
* **Validasi Ganda:** Setiap berkas unggahan (logo kop sekolah, gambar soal, file impor `.xlsx`/`.docx`) diperiksa berdasarkan **ekstensi, MIME type, dan *magic bytes*** (menolak berkas yang menyamar dengan `HTTP 422 INVALID_FILE_TYPE`).
* **Batas Ukuran Ketat:** Logo kop surat ≤2 MB (PNG/JPG/WebP), gambar soal ≤1 MB, file impor `.xlsx`/`.docx` ≤5 MB (maksimal 1.000 baris siswa atau 200 butir soal per unggahan).
* **Pencegahan Formula Injection (CSV/Excel):** Saat mengekspor file `.xlsx` (Buku Nilai, e-Rapor, Rekap Ujian), nilai teks yang diawali karakter `=`, `+`, `-`, atau `@` di-*escape* aman agar tidak dieksekusi sebagai rumus berbahaya di Microsoft Excel.

### 5.3 HTTP Security Headers & Rate Limiting
* **Security Headers Wajib (Next.js / Vercel):**
  * `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  * `Content-Security-Policy` (ketat membatasi `script-src`, `connect-src` hanya ke domain sendiri + Supabase Realtime/Storage + Sentry, `frame-ancestors 'none'`)
  * `X-Frame-Options: DENY`
  * `X-Content-Type-Options: nosniff`
  * `Referrer-Policy: strict-origin-when-cross-origin`
  * `Permissions-Policy` (menonaktifkan kamera/mikrofon/geolokasi kecuali izin kamera lokal saat pemindaian QR jika dipakai)
* **Rate Limiting (*Sliding Window*, mengembalikan `HTTP 429 RATE_LIMIT_EXCEEDED`):**
  * Login & registrasi staf: maks. 10 permintaan / 15 menit per IP + per email.
  * Gabung ujian siswa (Kode + PIN): maks. 15 permintaan / 5 menit per IP.
  * *Heartbeat* & *batch sync* ujian: maks. 12 permintaan / menit per `attempt_id` (melonggarkan toleransi saat re-koneksi pasca offline, tetap mencegah banjir permintaan).
  * Endpoint AI (`curriculum-admin` & `question-bank`): maks. 10 permintaan / menit per tenant + penegakan kuota atomik `ai_quota_ledger`.
  * *Catatan Arsitektur Portofolio:* Pada tahap awal serverless, *rate limiter* dapat memakai *sliding window* terdistribusi berbasis tabel/Redis atau *in-memory* per instance dengan catatan jelas bahwa transisi ke *distributed store* (mis. Upstash Redis) menjadi prasyarat saat skala multi-region komersial (`PRODUCTION_READINESS.md`).

---

## 6. Tata Kelola Privasi AI (*AI Privacy Guardrails*, `SEC-005`)

1. **Larangan Mutlak PII Siswa ke LLM (`NFR-005`):** Modul `ai-gateway` secara arsitektural tidak memiliki akses baca ke tabel `students`, `exam_attempts`, `exam_answers`, maupun `gradebook_entries`. Data nama siswa, NIS/NISN, nilai, dan catatan perilaku **tidak pernah** dikirimkan ke penyedia AI pihak ketiga.
2. **Validasi *Allowlist* & *PII-Scrubbing Filter*:** Sebelum mengirim permintaan ke Vercel AI SDK, `ai-gateway` hanya meneruskan field kurikulum terstruktur (`subject_name`, `phase`, `cp_text`, `topic`, `effective_weeks`, `jp_per_week`, `pedagogy_model`, `facility_context`) dan menjalankan detektor/pembersih pola PII (alamat email, nomor telepon Indonesia, nomor 10–16 digit menyerupai NIK/NISN) pada input teks bebas guru.
3. **Human-in-the-Loop & Transparansi:** Seluruh keluaran AI ditandai `is_ai_draft = true`, menampilkan peringatan wajib tinjauan guru, dan tidak pernah dipublikasikan otomatis ke siswa tanpa aksi eksplisit guru.
4. **Kebijakan Nol Pelatihan (*Zero Data Retention / No Training*):** Saat konfigurasi API LLM komersial (Gemini / Claude), wajib menggunakan tier API berbayar yang secara kontraktual tidak memakai data prompt untuk melatih model dasar.

---

## 7. Kepatuhan Regulasi Indonesia: UU PDP, PP No. 33/2026 & PP TUNAS (`SEC-006`)

Merujuk pada temuan regulasi Indonesia per November 2026 (*point-in-time*; wajib diverifikasi ulang oleh penasihat hukum sebelum rilis komersial):
* **UU No. 27 Tahun 2022 (UU PDP) & PP No. 33 Tahun 2026** (mulai berlaku penuh **16 Januari 2027**) mewajibkan kejelasan peran Pengendali Data (Sekolah) vs. Pemroses Data (LokaAjar), *Data Processing Agreement (DPA)*, penilaian dampak transfer lintas batas untuk API AI luar negeri, serta pelaporan insiden kebocoran data maksimal **3×24 jam**.
* **UU PDP Pasal 25 & PP No. 17 Tahun 2025 (PP TUNAS)** mengatur pelindungan ketat data anak di ruang digital dan melarang *profiling* komersial terhadap anak.

### Implementasi Kepatuhan pada LokaAjar
| Kewajiban Regulasi | Implementasi Teknis & Prosedural di LokaAjar |
| :--- | :--- |
| **Pelindungan Data Anak (PP TUNAS & Pasal 25 UU PDP)** | Tanpa akun siswa permanen; tanpa iklan/pelacak pihak ketiga; tanpa pengiriman PII anak ke AI; data siswa hanya diakses oleh Guru & Admin sekolah yang bersangkutan. |
| **Transparansi & Dokumen Hukum** | Menyediakan halaman **Syarat & Ketentuan**, **Kebijakan Privasi**, serta templat **Perjanjian Pemrosesan Data Sekolah (*School DPA*)** yang dapat diunduh langsung dari menu `Pengaturan → Privasi & Data` (memperbaiki celah 403 pada dokumen referensi). |
| **Hak Akses, Portabilitas & Hapus Data (*Right to Erasure*)** | Admin Sekolah dapat mengekspor seluruh rekap nilai/dokumen sekolah dan mengajukan **Penghapusan Data Tenant** (`DELETION_PENDING` dengan jendela batal 7 hari → penghapusan tuntas seluruh baris `tenant_id` di skema `lokaajar` + seluruh objek di `lokaajar-files/tenants/{tenant_id}/`). |
| **Residensi Data (*Data Residency*)** | *Tahap Portofolio:* Berjalan pada instance Supabase aktif yang sudah tersedia. *Syarat Komersialisasi Publik:* Migrasi skema `lokaajar` ke server database berlokasi di region **Jakarta (`asia-southeast2` / `ap-southeast-3`)** sebelum melayani sekolah negeri/publik secara komersial. |
| **Penanganan Insiden Kebocoran Data** | Prosedur tanggap insiden terdokumentasi di `PRODUCTION_READINESS.md` dengan target notifikasi tertulis kepada Sekolah terdampak dan otoritas terkait dalam **≤ 3×24 jam**. |

---

## 8. Manajemen Rahasia, Audit Trail & Privasi Observabilitas (`SEC-007`)

1. **Manajemen Rahasia (*Secrets Management*):**
   * Dilarang keras menyimpan kredensial, token API, atau `DATABASE_URL` di dalam kode sumber atau riwayat Git.
   * Wajib memisahkan rahasia antar lingkungan (`dev` / `staging` / `prod`) serta memisahkan `BETTER_AUTH_SECRET` dan `EXAM_JWT_SECRET`.
   * Pemindaian rahasia otomatis (**Gitleaks**) wajib aktif di *pre-commit hook* lokal dan di CI pipeline (`CI_CD_DEPLOYMENT.md`).
2. **Jejak Audit *Append-Only*:**
   * Tabel `tenant_audit_logs`, `exam_proctor_logs`, dan `ai_quota_ledger` bersifat *append-only* (kebijakan RLS & hak akses DB menolak `UPDATE` dan `DELETE` oleh peran runtime aplikasi).
   * Seluruh aksi sensitif (perubahan peran guru, *unlock* / *force submit* ujian, ekspor data, permintaan hapus tenant, perubahan paket) wajib mencatat `actor_user_id`, `tenant_id`, `action`, `target_id`, dan `created_at` UTC.
3. **Privasi Log & Telemetry (*PII Redaction*):**
   * *Structured JSON Logger* dan integrasi **Sentry** wajib menerapkan *redaction filter* yang otomatis menyensor field `password`, `token`, `cookie`, `authorization`, `pin`, `email`, `full_name`, dan `student_number` sebelum log ditulis atau dikirim keluar.
   * Respons error API kepada klien dilarang membocorkan *stack trace*, kueri SQL, atau nama skema internal (`lokaajar`).

---

## 9. Daftar Periksa Verifikasi Keamanan (*Security Verification Checklist*)

Seluruh item berikut wajib terverifikasi otomatis atau manual sebelum rilis MVP (terhubung ke `TESTING_STRATEGY.md`):

| ID Kontrol | Kriteria Verifikasi Wajib | Metode Uji Target |
| :--- | :--- | :--- |
| **`SEC-001`** | 1 email multi-peran berfungsi; peran tidak aktif langsung diblokir (`403`); Pengawas Ruang A ditolak di Ruang B; *1-device binding* menolak perangkat ke-2 (`409`). | Integration & E2E (`TEST-002`) |
| **`SEC-002`** | Uji lintas tenant (*Cross-Tenant Isolation*) pada seluruh tabel bertenant mengembalikan 0 baris / `403`; peran DB runtime terbukti `NOBYPASSRLS` dan tidak bisa mengakses skema `public`. | Automated RLS Test (`TEST-003`) |
| **`SEC-003`** | Payload ujian siswa tidak mengandung kunci jawaban; perubahan jam klien tidak menambah durasi server; *late sync* melewati *grace window* ditolak (`LATE_CUTOFF`). | Unit & Integration (`TEST-004`) |
| **`SEC-004`** | Payload XSS pada teks soal dinetralisasi; unggahan berkas *spoofed MIME* ditolak (`422`); *security headers* (HSTS, CSP, `X-Frame-Options: DENY`, `nosniff`) hadir pada respons; *rate limiter* mengembalikan `429`. | Integration & E2E (`TEST-005`) |
| **`SEC-005`** | Inspeksi *mock* `ai-gateway` memastikan 0 field dari tabel `students` terkirim ke LLM dan pola email/telepon dibersihkan oleh *PII scrubber*. | Unit Test (`TEST-006`) |
| **`SEC-006`** | Alur *Right to Erasure* menghapus seluruh baris `tenant_id` di skema `lokaajar` dan objek pada prefix Storage terkait tanpa menyentuh tenant atau proyek lain. | Integration Test (`TEST-003`) |
| **`SEC-007`** | Gitleaks lulus (0 rahasia bocor); `UPDATE`/`DELETE` pada tabel audit ditolak DB; log error & event Sentry bebas dari token/cookie/PII siswa. | CI Gate & Integration (`TEST-005`) |