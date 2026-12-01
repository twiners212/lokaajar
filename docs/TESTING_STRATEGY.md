# TESTING_STRATEGY.md — Strategi Pengujian, Jaminan Kualitas & Load Testing: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`), `DATABASE_SCHEMA.md` (v0.1.0 — `APPROVED`), `SECURITY_PRIVACY.md` (v0.1.0 — `APPROVED`), `API_CONTRACTS.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Filosofi Pengujian

Dokumen ini menetapkan strategi pengujian berlapis, katalog skenario uji wajib (`TEST-001`–`TEST-008`), kebijakan isolasi data uji pada **Supabase bersama**, standar *load testing* ujian serentak, serta kriteria kelulusan rilis untuk **LokaAjar Phase 1 MVP**.

### Prinsip Pengujian Inti
1. **Risk-Driven Testing:** Prioritas pengujian tertinggi ditempatkan pada area berisiko fatal: **isolasi multi-tenant RLS & koeksistensi skema `lokaajar`**, **ketahanan offline & sinkronisasi ujian**, **akurasi matematis psikometri CTT**, dan **privasi AI (*zero PII*)**.
2. **Ephemeral & Self-Contained Fixtures:** Setiap *suite* uji integrasi dan E2E membuat tenant/data uji sementara (*ephemeral*) sendiri dengan UUID unik dan membersihkan datanya di akhir pengujian—tidak pernah bergantung pada baris data demo bersama yang rentan termutasi.
3. **Nol Dampak ke Proyek Lain di Supabase (`NFR-004`):** Seluruh pengujian database dijalankan pada PostgreSQL lokal (Docker) atau skema uji terisolasi (`lokaajar_test` / `lokaajar_dev`), dengan larangan keras menyentuh skema `public`, `auth`, atau skema produksi `lokaajar`.
4. **Deterministik & Bebas *Flakiness*:** Pengujian tidak memanggil API LLM eksternal sungguhan atau gateway pembayaran produksi; seluruh dependensi eksternal di-*mock* pada batas adapter (`ai-gateway`, `payment-adapter`).

---

## 2. Piramida Pengujian & Perangkat (*Tooling*)

~~~text
                    /\
                   /  \       [4] Load & Resilience Tests (k6 / Artillery)
                  /----\          Simulasi 500-2.000 heartbeat ujian serentak
                 /      \
                /--------\    [3] End-to-End & Mobile UX Tests (Playwright)
               /          \       Alur penuh Guru, Pengawas, Siswa (375x812), 3 Game
              /------------\
             /              \ [2] Integration, API & RLS Security Tests (Vitest)
            /                \    Route Handlers, PostgreSQL RLS, Koeksistensi Skema
           /------------------\
          /                    \ [1] Unit Tests (Vitest)
         /                      \    Rumus CTT, Kalkulasi JP, PII Scrubber, Zod, State Machine
        /________________________\
~~~

| Lapisan Uji | Perangkat Utama | Fokus Pengujian | Waktu Eksekusi Target |
| :--- | :--- | :--- | :--- |
| **1. Unit Tests** | **Vitest** | Logika murni: rumus CTT ($P$, $D$, pengecoh, KR-20/Alpha), kalkulasi JP Prota/Promes, validasi Zod, *PII scrubber*, *Excel formula escaping*, dan transisi *3-strike state machine*. | < 15 detik (setiap commit / PR) |
| **2. Integration & RLS Tests** | **Vitest + PostgreSQL (`lokaajar_test`)** | Kontrak `/api/v1/*`, isolasi lintas tenant (`FORCE RLS`), hak akses peran DB `NOBYPASSRLS`, imutabilitas tabel audit, transaksi kuota AI atomik, dan penghapusan tenant. | < 60 detik (setiap PR) |
| **3. E2E & Accessibility Tests** | **Playwright** (+ `@axe-core/playwright`) | Alur kritis antar-peran (Admin → Guru → Pengawas → Siswa mobile `375×812`), simulasi *offline/online* browser, *3-strike lock & unlock*, ekspor file, dan audit kontras WCAG 2.1 AA (Light/Dark). | < 3 menit (setiap PR ke `main`) |
| **4. Load & Concurrency Tests** | **k6** (atau **Artillery**) | Uji beban *jittered HTTP heartbeat* & *batch sync* 500–2.000 peserta ujian serentak terhadap Supavisor pooling + batas koneksi Supabase. | Pra-rilis & pasca perubahan `exam-engine` |

---

## 3. Katalog Suite Pengujian Wajib (`TEST-001` – `TEST-008`)

### `TEST-001` — Akurasi Deterministik Psikometri CTT & Kalkulasi Kurikulum (`P0`)
* **Tipe:** Unit Test (Vitest)
* **Referensi:** `FR-004`, `FR-006`, `FR-014`
* **Skenario Wajib:**
  1. Verifikasi perhitungan **Tingkat Kesukaran ($P$)**, **Daya Beda ($D$, kelompok atas/bawah 27%)**, **Distribusi Pengecoh**, dan **Reliabilitas (KR-20 untuk PG murni; Cronbach's Alpha untuk campuran)** terhadap dataset acuan manual dengan toleransi galat $\le 0,001$.
  2. Verifikasi klasifikasi rekomendasi butir (`REUSE`, `FIX`, `REPLACE`) dan pemisahan daftar `TUNTAS (≥ KKTP)` vs `REMEDIAL (< KKTP)` beserta daftar topik yang belum dikuasai.
  3. Verifikasi *edge cases*: kelas berukuran kecil ($N < 15$ memicu `small_sample_warning: true` tanpa *NaN* atau *division-by-zero*), seluruh siswa menjawab benar ($P=1$), seluruh siswa menjawab salah ($P=0$), dan seluruh siswa memperoleh skor identik (varians total $= 0$).
  4. Verifikasi penilaian otomatis 3 tipe objektif (`MCQ`, `SHORT_ANSWER` *case-insensitive* multi-kunci, `MATCHING`) serta perhitungan ulang `final_score_100` saat guru memasukkan skor esai manual.
  5. Verifikasi perhitungan `total_jp` deterministik pada Prota/Promes dari `effective_weeks × jp_per_week`.
  6. Verifikasi basis data referensi CP & 8 Dimensi Profil Lulusan Permendikdasmen No. 13/2025 (`FR-004`): pencarian `level + phase + subject` mengembalikan CP resmi secara otomatis dengan konsumsi `0 unit AI`.

### `TEST-002` — Autentikasi 1 Email Multi-Peran, RBAC & *1-Device Binding* (`P0`)
* **Tipe:** Integration Test (Vitest) & E2E (Playwright)
* **Referensi:** `FR-002`, `FR-010`, `FR-013`, `SEC-001`
* **Skenario Wajib:**
  1. Pengguna dengan peran ganda (`SCHOOL_ADMIN` + `TEACHER`) dapat berpindah peran via `POST /api/v1/auth/switch-role` tanpa *logout* dan hak akses endpoint langsung mengikuti `active_role`.
  2. Pengguna yang mencoba beralih ke peran yang tidak dimilikinya ditolak (`HTTP 403 FORBIDDEN_ROLE`).
  3. Keanggotaan yang dinonaktifkan Admin (`is_active = false`) langsung memblokir permintaan berikutnya (`HTTP 403 MEMBERSHIP_DEACTIVATED`) meski cookie sesi masih aktif.
  4. Pengawas yang ditugaskan di Ruang A dapat memantau/membuka kunci peserta Ruang A, namun ditolak (`HTTP 403/404`) saat mencoba mengakses endpoint monitor atau aksi pengawas Ruang B.
  5. Siswa yang sudah bergabung dari Perangkat 1 ditolak (`HTTP 409 DEVICE_MISMATCH`) saat nama yang sama dicoba dari Perangkat 2; setelah Pengawas menekan `Reset Perangkat`, Perangkat 2 berhasil masuk dan memuat ulang seluruh jawaban terakhir yang tersinkron di server.

### `TEST-003` — Isolasi Multi-Tenant RLS, Koeksistensi Supabase & *Right to Erasure* (`P0`)
* **Tipe:** Database & API Integration Test (Vitest terhadap PostgreSQL nyata)
* **Referensi:** `FR-001`, `FR-008`, `NFR-004`, `NFR-005`, `SEC-002`, `SEC-006`, `SEC-007`
* **Skenario Wajib:**
  1. **Cross-Tenant Isolation:** Membuat `Tenant A` dan `Tenant B` secara paralel; setiap endpoint baca/ubah/hapus milik `Tenant A` yang dipanggil menggunakan sesi `Tenant B` (termasuk menyuntikkan UUID sumber daya `Tenant A` di path/body) wajib mengembalikan `0 baris` / `HTTP 403` / `HTTP 404`.
  2. **Fail-Closed RLS Verification:** Menjalankan kueri langsung dengan peran database runtime tanpa `SET LOCAL app.current_tenant_id` wajib mengembalikan `0 baris` pada seluruh tabel bertenant.
  3. **Verifikasi Peran DB & Koeksistensi Supabase:** Memastikan peran runtime memiliki atribut `rolbypassrls = false` (`NOBYPASSRLS`), tidak memiliki hak tulis/hapus pada skema `public`, dan tabel migrasi berada di dalam skema target (`lokaajar_test`), bukan di `public`.
  4. **Audit Trail Immutability:** Percobaan `UPDATE` dan `DELETE` langsung oleh peran runtime pada `tenant_audit_logs`, `exam_proctor_logs`, dan `ai_quota_ledger` wajib ditolak oleh PostgreSQL.
  5. **Penghapusan Data Tenant (*Right to Erasure*):** Menjalankan alur penghapusan `Tenant A` memverifikasi 0 baris tersisa milik `Tenant A` di seluruh tabel skema `lokaajar_test` dan 0 objek tersisa di prefix Storage `tenants/{tenantA}/`, sementara seluruh data `Tenant B` tetap utuh 100%.
  6. **Isolasi *Pustaka Bersama* (`FR-008`):** Dokumen berstatus `SHARED_LIBRARY` milik `Tenant A` dapat dilihat dan disalin (*clone*) oleh guru lain pada `Tenant A`, namun mengembalikan `0 baris` / `HTTP 403/404` bagi pengguna `Tenant B`.

### `TEST-004` — Ketahanan Offline (`IndexedDB`), *Grace Window* & *3-Strike Anti-Cheat* (`P0`)
* **Tipe:** Integration Test (Vitest) & E2E Mobile (Playwright `375×812`)
* **Referensi:** `FR-010`, `FR-011`, `FR-012`, `NFR-003`, `SEC-003`
* **Skenario Wajib:**
  1. **Zero Answer-Key Leakage:** Memeriksa respons JSON `POST /api/v1/student/exam/join` dan `sync` tidak mengandung field `answer_key_json`, `is_correct`, maupun `rubric_text`.
  2. **Offline Recovery E2E:** Di browser Playwright mobile (`375×812`), aktifkan mode offline (`context.setOffline(true)`), jawab 10 soal (termasuk mengubah jawaban soal yang sama 3 kali), verifikasi indikator UX berubah ke `"Tersimpan di HP — Menunggu Sinyal"`, muat ulang/pulihkan koneksi (`setOffline(false)`), dan verifikasi 100% jawaban terbaru tersinkron idempoten ke server.
  3. **Idempotensi Urutan (`client_seq`):** Mengirim paket *sync* dengan `client_seq: 2` setelah `client_seq: 5` sudah tersimpan di server tidak boleh menimpa jawaban `client_seq: 5`.
  4. **Server-Authoritative Timer & *Grace Window*:** Memundurkan jam sistem klien tidak memperpanjang batas waktu; pengiriman sinkronisasi pada `server_ends_at + 20 dtk` (dalam *grace window* 30 dtk) diterima (`200 OK`), sedangkan pada `server_ends_at + 45 dtk` ditolak deterministik (`422 LATE_CUTOFF`).
  5. **3-Strike Lock & Proctor Unlock:** Simulasi 3 kali `visibilitychange` (keluar halaman) mengunci layar siswa (`LOCKED`), menolak pembaruan jawaban (`422 EXAM_LOCKED`), menampilkan siswa pada panel `"Perlu Tindakan"` layar pantau guru (`SCR-08`), lalu klik `Buka Kunci` oleh guru membuka kembali layar siswa secara otomatis dengan jawaban sebelumnya tetap utuh.

### `TEST-005` — Keamanan Aplikasi, Impor/Ekspor Berkas, Headers & `/api/health` (`P0`–`P1`)
* **Tipe:** Integration & E2E Test (Vitest + Playwright)
* **Referensi:** `FR-003`, `FR-007`, `FR-009`, `FR-015`, `NFR-008`, `SEC-004`, `SEC-007`
* **Skenario Wajib:**
  1. **XSS Neutralization:** Memasukkan payload `<script>alert(1)</script><img src=x onerror=alert(1)>` pada teks soal dan dokumen RPM dibersihkan sebelum tersimpan dan tidak tereksekusi di browser.
  2. **File Upload Magic-Bytes Check:** Mengunggah berkas teks/script yang diganti ekstensi menjadi `.png` atau `.xlsx` ditolak (`422 INVALID_FILE_TYPE`); berkas melebihi batas ukuran ditolak (`413`/`422`).
  3. **Impor Excel Siswa & Bank Soal:** Pratinjau impor mendeteksi duplikat NIS dan baris rusak secara akurat; *commit* menyimpan hanya baris valid tanpa memotong kuota AI (`0 unit AI`).
  4. **Ekspor Dokumen & Pencegahan *Excel Formula Injection*:** Ekspor `.docx`, `.pdf` berkop sekolah, dan `.xlsx` format **e-Rapor** menghasilkan berkas valid yang dapat di-parse; nama/catatan siswa diawali `=CMD|...` di-*escape* aman pada sel Excel.
  5. **Security Headers, Rate Limiting & Log Redaction:** Memverifikasi kehadiran header `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`; lonjakan permintaan pada endpoint login/gabung ujian mengembalikan `429 RATE_LIMIT_EXCEEDED` + `Retry-After`; log error & respons `500` bebas dari token, cookie, password, PII siswa, maupun nama skema database.
  6. **Health Probe:** `GET /api/health?probe=live` mengembalikan `200`, dan `?probe=ready` memverifikasi konektivitas skema `lokaajar`.

### `TEST-006` — Privasi *AI Gateway* (*Zero PII*) & Atomisitas Kuota AI (`P0`)
* **Tipe:** Unit & Integration Test (Vitest dengan *Mock LLM Adapter*)
* **Referensi:** `FR-005`, `FR-006`, `FR-009`, `NFR-005`, `NFR-007`, `SEC-005`
* **Skenario Wajib:**
  1. **Zero Student PII to LLM:** Memeriksa argumen *mock* panggilan LLM pada generator Prota/RPM/LKPD dan generator Bank Soal tidak pernah menyertakan data dari tabel `students`, `exam_attempts`, atau `gradebook_entries`.
  2. **PII Scrubber:** Input teks bebas guru yang secara tidak sengaja menyertakan email (`guru@sekolah.sch.id`), nomor HP (`081234567890`), atau nomor 16 digit otomatis disensor menjadi placeholder aman sebelum mencapai adapter LLM.
  3. **Atomic Quota Deduction & Compensating Rollback:** Panggilan AI sukses memotong tepat `1 unit AI` dan mencatat 1 baris `-1` pada `ai_quota_ledger`; simulasi *timeout*/error dari penyedia LLM mengembalikan `502 AI_PROVIDER_ERROR_REFUNDED`, mencatat baris `+1 (ROLLBACK_FAILURE)`, dan mengembalikan saldo kuota ke nilai semula.
  4. **Quota Exhausted & Idempotency:** Ketika saldo unit AI $= 0$, panggilan ditolak (`422 TENANT_QUOTA_EXCEEDED`) tanpa memanggil LLM; pengiriman ganda dengan `Idempotency-Key` yang sama hanya memotong kuota 1 kali.

### `TEST-007` — Load & Concurrency Test Ujian Serentak (`P0` Pra-Rilis)
* **Tipe:** Performance & Load Test (**k6**) terhadap lingkungan `staging` / lokal terisolasi
* **Referensi:** `NFR-001`, `NFR-002`
* **Profil Skenario Beban:**
  * **Target Baseline MVP (Paket Sekolah Besar):** **500 Virtual Users (VUs)** bergabung secara bertahap dalam 2 menit (*ramp-up*), lalu mengirimkan *jittered HTTP sync* setiap 10–15 detik selama 10 menit, diakhiri gelombang pengumpulan (*submit*) dalam 60 detik terakhir.
  * **Target Stress Test (Margin Keamanan):** **1.000–2.000 VUs** simulasi lonjakan awal jam PTS/PAS serentak.
  * **Simulasi Pengawas Paralel:** 10 VUs melakukan *polling* `GET /monitor` setiap 10 detik bersamaan dengan beban siswa.
* **Kriteria Kelulusan (*Pass Thresholds*):**
  * Error rate HTTP 5xx / *database connection pool timeout*: **< 0,1%** pada 500 VUs.
  * Latensi `POST /api/v1/student/exam/sync`: **P95 ≤ 400 ms**, **P99 ≤ 1.000 ms**.
  * Latensi `GET /api/v1/exam-sessions/:id/monitor`: **P95 ≤ 500 ms**.
  * Tidak terjadi kelelahan koneksi Supavisor dan tidak ada penurunan performa signifikan di luar skema uji.

### `TEST-008` — 3 Mode Permainan Kelas, Supabase Realtime & Aksesibilitas UI (`P1`)
* **Tipe:** Integration & E2E Multi-Context (Playwright)
* **Referensi:** `FR-016`, `NFR-006`, `SEC-003`
* **Skenario Wajib:**
  1. **3 Mode Game End-to-End:** Host (desktop `1280×720`) + 4 peserta siswa (mobile `375×812`) menjalankan `Kuis Serentak` (live & mode PR tanpa proyektor), `Tarik Tambang Tim` (verifikasi penyeimbangan rata-rata tarikan saat Tim A = 3 orang & Tim B = 1 orang, plus mode layar terbagi), dan `Tantangan Kelas` (penurunan HP bos kooperatif).
  2. **Integritas Skor & Kanal:** Verifikasi kanal Realtime memakai namespace `lokaajar:game:{sessionId}`, jawaban hanya divalidasi di backend (bukan angka skor dari klien), klien otomatis memanggil `unsubscribe()` saat status `GAME_FINISHED`, dan layar akhir menampilkan rekap soal paling banyak salah.
  3. **Audit Aksesibilitas & Visual (WCAG 2.1 AA):** Menjalankan pemindaian `@axe-core/playwright` pada seluruh layar utama (`SCR-01`–`SCR-13`) dalam **Light Mode** dan **Dark Mode** dengan target **0 pelanggaran *Critical* dan *Serious***, serta memverifikasi target sentuh opsi soal mobile ≥ `44×44 px` dan navigasi keyboard `Ctrl+K` / `Esc`.

---

## 4. Manajemen Lingkungan & Data Uji (*Test Data Strategy*)

| Lingkungan Uji | Basis Data Target | Sumber Data Uji | Aturan Pembersihan |
| :--- | :--- | :--- | :--- |
| **Lokal (Developer)** | PostgreSQL Docker lokal atau skema `lokaajar_dev` | *System seed* (`subscription_plans`, `curriculum_cp_references`) + *ephemeral factory* per tes | *Cleanup* otomatis per `tenant_id` uji setelah *suite* selesai. |
| **CI Pipeline (GitHub Actions)** | Service container PostgreSQL 16 (ephemeral di runner CI, skema `lokaajar`) | *System seed* + *ephemeral factory* per tes | Container dihancurkan otomatis setelah job CI selesai (0 dampak ke Supabase). |
| **Staging / Load Test** | Skema `lokaajar_staging` (atau instance uji terpisah) | *System seed* + skrip generator beban khusus (`NODE_ENV !== 'production'`) | Pembersihan ketat hanya berdasarkan daftar `tenant_id` uji beban. |

* **Larangan Keras:** Pengujian otomatis **dilarang** dijalankan terhadap skema produksi `lokaajar` dan dilarang menjalankan perintah *reset* global (`supabase db reset`).

---

## 5. Kebijakan Regresi & Keterhubungan CI Quality Gates

1. **Pre-Merge Gate (Setiap Pull Request ke `main`):** Wajib lulus 100% `TEST-001` (Unit CTT), `TEST-002` (RBAC), `TEST-003` (RLS & Koeksistensi), `TEST-004` (Offline & 3-Strike), `TEST-005` (Keamanan & Ekspor), `TEST-006` (AI Privacy & Kuota), serta *smoke suite* `TEST-008` (E2E Playwright).
2. **Pre-Release Gate (Sebelum Promosi ke Produksi):** Wajib menjalankan *full suite* E2E + audit aksesibilitas `@axe-core` + *Load Test* `TEST-007` (khususnya bila terdapat perubahan pada `exam-engine`, `DATABASE_SCHEMA.md`, atau konfigurasi Supavisor).
3. **Target Cakupan (*Coverage Policy*):** Fokus pada cakupan cabang (*branch coverage*) **≥ 90%** untuk modul deterministik kritis (`psychometrics-ctt`, `billing-quota`, `ai-gateway` scrubber, `exam-engine` sync/lock state machine) daripada sekadar mengejar persentase global semu pada komponen UI pasif.

---

## 6. Matriks Keterlacakan Pengujian (*Test Traceability Matrix*)

| ID Suite | Kebutuhan Fungsional & Non-Fungsional | Kontrol Keamanan |
| :--- | :--- | :--- |
| **`TEST-001`** | `FR-004`, `FR-006`, `FR-014` | — |
| **`TEST-002`** | `FR-002`, `FR-010`, `FR-013` | `SEC-001` |
| **`TEST-003`** | `FR-001`, `FR-008`, `NFR-004`, `NFR-005` | `SEC-002`, `SEC-006`, `SEC-007` |
| **`TEST-004`** | `FR-010`, `FR-011`, `FR-012`, `NFR-003` | `SEC-003` |
| **`TEST-005`** | `FR-003`, `FR-007`, `FR-009`, `FR-015`, `NFR-008` | `SEC-004`, `SEC-007` |
| **`TEST-006`** | `FR-005`, `FR-006`, `FR-009`, `NFR-005`, `NFR-007` | `SEC-005` |
| **`TEST-007`** | `NFR-001`, `NFR-002` | — |
| **`TEST-008`** | `FR-016`, `NFR-006` | `SEC-003` |