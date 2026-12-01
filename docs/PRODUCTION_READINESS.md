# PRODUCTION_READINESS.md — Kesiapan Produksi, Observabilitas, Pemulihan & Runbook: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`), `DATABASE_SCHEMA.md` (v0.1.0 — `APPROVED`), `SECURITY_PRIVACY.md` (v0.1.0 — `APPROVED`), `API_CONTRACTS.md` (v0.1.0 — `APPROVED`), `TESTING_STRATEGY.md` (v0.1.0 — `APPROVED`), `CI_CD_DEPLOYMENT.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Siklus Hidup Kesiapan

Dokumen ini mendefinisikan standar kesiapan operasional (`OPS-005`–`OPS-008`), arsitektur observabilitas, strategi *backup* & *disaster recovery* khusus **Supabase bersama**, *runbook rollback* dan tanggap insiden (termasuk kewajiban pelaporan insiden **UU PDP / PP No. 33 Tahun 2026**), serta matriks kriteria penerimaan produksi bertingkat untuk **LokaAjar Phase 1 MVP**.

### Aturan Status Siklus Hidup Operasional
Tidak ada satu pun persyaratan operasional yang boleh dianggap selesai hanya karena sudah terdokumentasi. Setiap item wajib dilacak melalui **4 status resmi**:
1. **`Designed`** — Spesifikasi arsitektur dan prosedur telah disetujui dalam dokumentasi.
2. **`Implemented`** — Konfigurasi, kode instrumentasi, atau infrastruktur telah dibangun.
3. **`Tested`** — Teruji di lingkungan lokal/CI/staging (termasuk simulasi gagal/pulih).
4. **`Verified in production`** — Terbukti berjalan nyata pada lingkungan produksi dan terverifikasi pasca-rilis.

*(Saat fase dokumentasi ini, seluruh item berada pada status **`Designed`**).*

---

## 2. Observabilitas, Pemantauan & Peringatan (`OPS-005`, `NFR-008`)

### 2.1 Pelacakan Error Real-Time (*Error Tracking* — Sentry)
* **Cakupan:** Menangkap seluruh *unhandled exception* di Frontend (Next.js Client/RSC) dan Backend (Route Handlers, Server Actions, AI Gateway, Document Export).
* **Tagging Rilis & Konteks:** Setiap event wajib membawa `SENTRY_RELEASE` (tag SemVer/SHA dari `CI_CD_DEPLOYMENT.md`), `environment` (`staging`/`production`), `request_id`, dan `module` (mis. `exam-engine`, `psychometrics-ctt`, `ai-gateway`).
* **PII Redaction Wajib (`SEC-007`):** *Hook* `beforeSend` pada Sentry wajib menyensor header `Authorization`/`Cookie`, body autentikasi, `pin`, `email`, `full_name`, dan `student_number` sebelum event dikirim keluar.
* **Pengelompokan & Peringatan:** Memisahkan *alert* untuk error kritis jalur ujian (`exam-engine` 5xx) dari error non-kritis agar tidak menimbulkan *alert fatigue*.

### 2.2 Health Check & External Uptime Monitoring
* **Endpoint `/api/health` (`API_CONTRACTS.md` §2.11):**
  * `GET /api/health?probe=live` → *Liveness check* instan (`HTTP 200`, tanpa kueri DB) untuk memastikan runtime Vercel aktif.
  * `GET /api/health?probe=ready` → *Readiness check* memverifikasi konektivitas Supavisor ke skema `lokaajar` (`SELECT 1` ringan, *timeout* ≤3 detik). Mengembalikan `HTTP 200` (`ready`) atau `HTTP 503` (`degraded`) tanpa membocorkan host/kredensial DB.
* **Pemantauan Uptime Eksternal:** Menggunakan layanan *uptime monitor* eksternal (mis. Better Stack / UptimeRobot / Checkly) yang memeriksa `GET /api/health?probe=ready` setiap **1–5 menit** dari minimal 2 wilayah Asia Tenggara (Singapura/Jakarta) dan mengirim notifikasi bila gagal 2 kali berturut-turut.

### 2.3 Structured JSON Logging & Kebijakan Retensi
* **Format Log Standar:** Seluruh log server dicetak dalam format **JSON terstruktur** berisi field wajib: `timestamp_utc`, `level` (`info`/`warn`/`error`), `request_id`, `tenant_id` (UUID saja, bukan nama sekolah jika sensitif), `module`, `event`, `duration_ms`, dan `status_code`.
* **Kebijakan Privasi & Akses Log:** *Redaction filter* wajib aktif di tingkat logger (`SEC-007`); akses baca log dibatasi hanya kepada pemilik/operator infrastruktur dengan retensi log aplikasi standar 30 hari (log audit kepatuhan tetap disimpan di `tenant_audit_logs`).

### 2.4 Matriks Peringatan Operasional (*Actionable Alerts*)
| Kondisi Pemicu (*Trigger*) | Ambang Batas (*Threshold*) | Tingkat | Tindakan Operasional |
| :--- | :--- | :---: | :--- |
| **Uptime Readiness Down** | `/api/health?probe=ready` gagal 2× berturut-turut | **P1 — Kritis** | Periksa status Supabase/Supavisor & Vercel; jalankan *runbook* insiden. |
| **Lonjakan Error Jalur Ujian** | HTTP 5xx pada `/api/v1/student/exam/*` > 1% dalam 5 menit | **P1 — Kritis** | Cek saturasi koneksi DB atau regresi rilis terbaru; siapkan *instant rollback* Vercel. |
| **Degradasi Latensi Sync** | P95 `POST /api/v1/student/exam/sync` > 1.000 ms selama 5 menit | **P2 — Tinggi** | Evaluasi antrean kueri Supavisor, lonjakan PTS/PAS, atau beban proyek lain di Supabase bersama. |
| **Kegagalan Penyedia AI** | Error `502 AI_PROVIDER_ERROR_REFUNDED` > 15% dalam 10 menit | **P2 — Tinggi** | Verifikasi status API Gemini/Claude & pastikan *rollback* kuota berjalan; pertimbangkan ganti `AI_PROVIDER` via env. |
| **Saturasi Koneksi / Kuota Supabase** | Koneksi pool > 80% atau kapasitas Realtime > 80% batas paket | **P2 — Tinggi** | Audit sesi game aktif yang belum *unsubscribe*; siapkan peningkatan paket Supabase atau pemisahan instance. |
| **Kegagalan Ekspor Dokumen** | Error pada `/export` atau `/print` > 5% dalam 15 menit | **P3 — Sedang** | Periksa batas memori serverless pada generator PDF/DOCX/XLSX. |

---

## 3. Backup, Disaster Recovery & Kemandirian Skema Supabase (`OPS-006`)

Karena LokaAjar berbagi instance Supabase dengan proyek portofolio lain (`NFR-004`), strategi pemulihan bencana dirancang agar **LokaAjar dapat dipulihkan secara mandiri tanpa menimpa data proyek lain**:

### 3.1 Strategi Backup Berlapis
1. **Backup Otomatis Platform (Supabase Daily Backup / PITR):** Berjalan otomatis di tingkat instance (enkripsi *at-rest* AES-256). *Catatan:* Melakukan *restore* penuh di tingkat instance Supabase akan memengaruhi seluruh proyek di instance yang sama—hanya digunakan pada skenario bencana total (*catastrophic failure*).
2. **Backup Logis Terisolasi Skema `lokaajar` (Wajib untuk Kemandirian):**
   * Ekspor logis otomatis harian dan sebelum setiap migrasi produksi menggunakan `pg_dump --schema=lokaajar --format=custom` melalui `DATABASE_MIGRATION_URL` (koneksi direct port `5432`).
   * Berkas backup dienkripsi dan disimpan terpisah di penyimpanan objek eksternal (bukan di dalam instance database yang sama) dengan kebijakan retensi **30 hari harian + 3 bulan bulanan**.
3. **Backup Aset Storage:** Metadata path tersimpan di DB; aset penting tenant (kop surat sekolah) dapat direplikasi berkala saat fase komersialisasi.

### 3.2 Target RPO, RTO & Latihan Pemulihan (*Restore Drill*)
| Metrik | Target Tahap Portofolio / Pilot | Target Tahap Komersial (Skala Penuh) |
| :--- | :--- | :--- |
| **RPO (*Recovery Point Objective*)** | ≤ 24 jam (backup logis harian skema `lokaajar`) | ≤ 5 menit (instance terdedikasi dengan PITR aktif) |
| **RTO (*Recovery Time Objective*)** | ≤ 4 jam (pemulihan skema `lokaajar` ke DB baru/skema baru) | ≤ 1 jam (prosedur otomatis + instance Jakarta) |
| **Jadwal *Restore Drill*** | 1× sebelum peluncuran publik pertama + setiap 90 hari | Setiap 30 hari secara terjadwal di lingkungan `staging` |

* **Prinsip Wajib:** *Backup* dianggap **belum terverifikasi** sampai berhasil di-*restore* ke database uji (`lokaajar_restore_drill`) dan lulus pemeriksaan integritas baris serta `TEST-003` (RLS).

---

## 4. Verifikasi Keamanan Infrastruktur & Aplikasi (`OPS-007`)

Setiap lapisan keamanan di bawah wajib diverifikasi langsung pada domain produksi sebelum dibuka ke pengguna:

| Lapisan | Kontrol Wajib | Cara Verifikasi Produksi |
| :--- | :--- | :--- |
| **Domain, DNS & TLS** | Domain kustom (`lokaajar.id`), TLS 1.2/1.3 aktif, pengalihan otomatis `HTTP → HTTPS` (`308`), DNS aman. | Uji `curl -I http://lokaajar.id` & pemeriksaan sertifikat SSL/TLS. |
| **HTTP Security Headers** | `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`. | Pemeriksaan header respons otomatis pada *post-deploy smoke test* (`CI_CD_DEPLOYMENT.md`). |
| **Cookies & CORS** | Cookie Better Auth & Exam Session JWT bertanda `HttpOnly; Secure; SameSite=Lax`; CORS ketat hanya mengizinkan origin `NEXT_PUBLIC_APP_URL`. | Inspeksi *Set-Cookie* dan uji permintaan *cross-origin* ditolak. |
| **Validasi & Rate Limiting** | Zod `.strict()` pada seluruh mutasi; *rate limiter* aktif (`429` + `Retry-After`); validasi *magic bytes* unggahan; respons error bebas *stack trace*. | Terverifikasi di `TEST-005` & uji *smoke* produksi. |

---

## 5. Runbook Rollback & Tanggap Insiden (`OPS-008`)

### 5.1 Runbook Rollback Aplikasi & Kompatibilitas Skema
Karena seluruh migrasi database mematuhi pola **Expand-and-Contract** (`DATABASE_SCHEMA.md` §6.1, `CI_CD_DEPLOYMENT.md` §6.1), versi aplikasi sebelumnya tetap kompatibel dengan skema database baru (*backward-compatible*).

**Langkah Eksekusi Rollback (< 5 menit):**
1. **Konfirmasi Pemicu:** Error 5xx > 1% pada jalur ujian/login, *post-deploy smoke test* gagal, atau regresi fungsional kritis pasca-rilis.
2. **Instant Rollback Aplikasi (Vercel):** Buka *Vercel Deployments* → pilih *immutable build artifact* terakhir yang berstatus stabil → klik **`Promote to Production`** (atau via CLI `vercel rollback`). Lalu lintas kembali ke versi stabil dalam < 60 detik.
3. **Evaluasi Skema Database:**
   * Jika migrasi yang baru diterapkan hanya bersifat *Expand* (menambah tabel/kolom baru opsional): **jangan** menjalankan `DROP` mundur secara tergesa-gesa; biarkan skema tetap utuh agar tidak merusak data baru yang sempat masuk.
   * Jika migrasi merusak integritas data secara akut di skema `lokaajar`: aktifkan mode pemeliharaan sementara, pulihkan *logical snapshot* pra-deploy khusus skema `lokaajar` (`pg_restore --schema=lokaajar` — **tanpa menyentuh skema `public`/`auth`**), lalu verifikasi `/api/health?probe=ready`.
4. **Verifikasi & Post-Mortem:** Jalankan *smoke test* produksi, tandai insiden di Sentry, dan tulis analisis akar masalah serta *regression test* baru sebelum *re-deploy*.

### 5.2 Runbook Insiden Kebocoran Data (Kepatuhan UU PDP / PP No. 33/2026)
Jika terdeteksi dugaan akses tidak sah antar-tenant, kebocoran kredensial, atau kebocoran PII siswa:
1. **Jam 0–2 (Kontainmen):** Cabut/rotasi seluruh rahasia terkait (`BETTER_AUTH_SECRET`, `EXAM_JWT_SECRET`, `DATABASE_URL`, `AI_API_KEY`); blokir sesi atau tenant terdampak; amankan bukti log audit (`tenant_audit_logs`, `exam_proctor_logs`, log Vercel/Supabase).
2. **Jam 2–24 (Investigasi Dampak):** Identifikasi cakupan `tenant_id`, jenis data terdampak, jumlah subjek data, dan akar penyebab teknis.
3. **Maksimal 3×24 Jam (Notifikasi Wajib):** Kirim pemberitahuan tertulis kepada **Admin Sekolah (Pengendali Data)** yang terdampak dan otoritas pelindungan data sesuai ketentuan UU PDP / PP No. 33 Tahun 2026 (memuat jenis data terdampak, waktu/kronologi kejadian, serta langkah remediasi yang telah diambil).
4. **Pasca-Insiden:** Terapkan perbaikan permanen, tambahkan uji keamanan otomatis baru di `TESTING_STRATEGY.md`, dan perbarui dokumentasi kontrol di `SECURITY_PRIVACY.md`.

---

## 6. Kriteria Penerimaan Kesiapan Produksi Bertingkat (*Tiered Acceptance Criteria*)

### Tier 1 — Wajib Sebelum Peluncuran Publik Pertama (*Must Have Before First Public Launch*)
| ID | Persyaratan Kesiapan Produksi | Target Verifikasi | Status Saat Ini |
| :--- | :--- | :--- | :---: |
| **`PR-101`** | **8 CI Quality Gates & Proteksi `main` Aktif** (Gitleaks, lint, type-check, audit, unit CTT, integrasi RLS, E2E Playwright, production build). | Seluruh PR ke `main` lulus 8/8 gate (`CI_CD_DEPLOYMENT.md`). | `Designed` |
| **`PR-102`** | **Isolasi Skema `lokaajar` & `NOBYPASSRLS` Terverifikasi** pada Supabase bersama (0 sentuhan ke skema `public`/`auth`). | Lulus `TEST-003` + inspeksi peran DB produksi. | `Designed` |
| **`PR-103`** | **Ketahanan Ujian Offline (`IndexedDB`) & 3-Strike Anti-Cheat** teruji end-to-end pada perangkat mobile. | Lulus `TEST-004` + uji coba nyata di HP Android/iOS. | `Designed` |
| **`PR-104`** | **Privasi AI (*Zero Student PII*) & Kuota Atomik** (termasuk *rollback* kuota saat gagal). | Lulus `TEST-006` + verifikasi tier API LLM *no-training*. | `Designed` |
| **`PR-105`** | **Kebersihan Data Produksi & System Seed:** 0 akun/data *dummy* di skema `lokaajar`; `subscription_plans` & `curriculum_cp_references` (Permendikdasmen 13/2025) terisi bersih. | Verifikasi kueri pasca-seed produksi (`OPS-004`). | `Designed` |
| **`PR-106`** | **Domain Kustom, TLS/HTTPS, Security Headers & Rate Limiting** aktif pada lingkungan produksi. | Lulus *post-deploy smoke test* & `TEST-005`. | `Designed` |
| **`PR-107`** | **Observabilitas Dasar Aktif:** Sentry (PII-redacted + release tag), `/api/health?probe=ready`, external uptime monitor, dan structured JSON logs. | Simulasi error uji muncul di Sentry bebas PII + uptime monitor hijau. | `Designed` |
| **`PR-108`** | **Backup Logis Skema `lokaajar` & 1× *Restore Drill* Berhasil** sebelum pengguna pertama masuk. | Eksekusi `pg_dump`/`pg_restore --schema=lokaajar` ke DB uji berhasil + lulus `TEST-003`. | `Designed` |
| **`PR-109`** | **Dokumen Hukum & Hak Privasi Tersedia:** Halaman Syarat & Ketentuan, Kebijakan Privasi, unduhan *School DPA*, dan fitur hapus data tenant aktif. | Akses publik halaman legal (`HTTP 200`, bukan `403`) + lulus `TEST-003`. | `Designed` |
| **`PR-110`** | **Baseline Load Test 500 VUs Ujian Serentak Lulus (`TEST-007`)** (error < 0,1%, P95 sync ≤ 400 ms, P95 monitor ≤ 500 ms). | Laporan k6 500 VUs lulus pada lingkungan staging/uji (`NFR-002`). | `Designed` |

### Tier 2 — Wajib Sebelum Peningkatan Skala (*Must Have Before Scaling / Komersialisasi Sekolah*)
| ID | Persyaratan Kesiapan Produksi | Target Verifikasi | Status Saat Ini |
| :--- | :--- | :--- | :---: |
| **`PR-201`** | **Migrasi ke Instance Database Terdedikasi Region Jakarta (`asia-southeast2`)** dengan PITR aktif (lepas dari Supabase bersama portofolio). | Pemindahan skema `lokaajar` tanpa *downtime* panjang + RPO ≤ 5 menit. | `Designed` |
| **`PR-202`** | **Stress Load Test 1.000–2.000 VUs Ujian Serentak Lulus (`TEST-007`)** (error < 0,1%, P95 sync ≤ 400 ms pada lonjakan PTS/PAS skala penuh). | Laporan k6 stress test lulus pada infrastruktur skala penuh. | `Designed` |
| **`PR-203`** | **Distributed Rate Limiter (Upstash Redis / setara)** menggantikan *in-memory limiter* agar akurat lintas banyak instance serverless. | Uji lonjakan paralel lintas *cold start* konsisten mengembalikan `429`. | `Designed` |
| **`PR-204`** | **Gateway Pembayaran Produksi (Xendit/Midtrans Live) & Kesiapan SIPLah/PKP** untuk pengadaan Dana BOS sekolah negeri. | Verifikasi transaksi VA/QRIS live & rekonsiliasi webhook. | `Designed` |
| **`PR-205`** | **Latihan *Restore Drill* & *Rollback Drill* Berkala (per 30 hari)** dengan catatan durasi RTO aktual. | Log latihan pemulihan terdokumentasi di bawah target RTO ≤ 1 jam. | `Designed` |

### Tier 3 — Peningkatan Operasional Masa Depan (*Future Operational Improvements*)
| ID | Persyaratan Kesiapan Produksi | Tujuan Jangka Panjang | Status Saat Ini |
| :--- | :--- | :--- | :---: |
| **`PR-301`** | **Dedicated Background Queue & Worker** untuk cetak massal (mis. 500+ Kartu Peserta PTS/PAS atau arsip ekspor tenant besar). | Mencegah *timeout* serverless pada sekolah besar (>500 siswa). | `Designed` |
| **`PR-302`** | **Pemisahan Engine Realtime Game (Cloudflare Durable Objects / Valkey)** jika ruang game serentak melampaui batas Supabase Realtime. | Mendukung ribuan pemain game lintas ratusan sekolah bersamaan. | `Designed` |
| **`PR-303`** | **Synthetic Monitoring Otomatis** (Playwright terjadwal tiap jam untuk alur login & gerbang ujian di produksi). | Deteksi proaktif gangguan *end-to-end* sebelum sekolah melapor. | `Designed` |
| **`PR-304`** | **Peninjauan Hukum Formal (DJKI Merek `LokaAjar` & Audit Kepatuhan UU PDP / PP 33/2026 oleh Konsultan Hukum).** | Mitigasi penuh risiko legal dan ekspansi ke Dinas Pendidikan. | `Designed` |