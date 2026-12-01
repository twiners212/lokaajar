# API_CONTRACTS.md — Spesifikasi Kontrak API, Sinkronisasi Offline & Protokol Realtime: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`), `DATABASE_SCHEMA.md` (v0.1.0 — `APPROVED`), `SECURITY_PRIVACY.md` (v0.1.0 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Konvensi Global API, Envelope Respons & Kode Error

Seluruh endpoint backend diimplementasikan sebagai **Next.js App Router Route Handlers** di bawah prefiks `/api/v1/*` (kecuali `/api/auth/*` untuk Better Auth dan `/api/health` untuk probe infrastruktur).

### 1.1 Model Autentikasi Permintaan
1. **Jalur Staf (`Auth: Staff Session`):** Menggunakan cookie sesi `HttpOnly` Better Auth. Konteks `tenant_id` dan `active_role` selalu dibaca dari sesi terverifikasi di server—tidak pernah dari *body* atau *query* klien (`SEC-002`).
2. **Jalur Siswa Ujian (`Auth: Student Exam Cookie`):** Menggunakan `HttpOnly` cookie berisi *Scoped Short-Lived Exam Session JWT* (`attempt_id`, `exam_session_id`, `tenant_id`, `device_token_hash`) (`SEC-001`).
3. **Jalur Siswa Game (`Auth: Game Participant Token`):** Menggunakan token sesi peserta singkat yang terikat pada `game_session_id` dan `participant_id`.
4. **Jalur Publik Terbatas (`Auth: Public`):** Hanya untuk registrasi sekolah, masuk ujian/game via kode, dan `/api/health`. Seluruhnya dilindungi *rate limiting* (`SEC-004`).

### 1.2 Envelope Respons Standar
Seluruh respons JSON menyertakan `request_id` (UUID) untuk korelasi log terstruktur (`NFR-008`) dan dilarang membocorkan *stack trace*, kueri SQL, atau nama skema database (`SEC-007`).

**Respons Berhasil (`200 OK` / `201 Created`):**
~~~json
{
  "ok": true,
  "request_id": "01937c8a-...",
  "data": {},
  "meta": {
    "server_time_utc": "2026-11-30T08:15:00.000Z",
    "pagination": {
      "next_cursor": null,
      "limit": 20,
      "total": 42
    }
  }
}
~~~

**Respons Gagal (`4xx` / `5xx`):**
~~~json
{
  "ok": false,
  "request_id": "01937c8a-...",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Input tidak valid.",
    "details": [
      { "field": "duration_minutes", "issue": "Minimal 5 menit" }
    ]
  }
}
~~~

### 1.3 Katalog Kode Error Standar
| HTTP Status | Kode Error (`error.code`) | Keterangan & Tindakan Klien |
| :-: | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Payload gagal validasi Zod; tampilkan pesan per field. |
| `401` | `UNAUTHORIZED` | Sesi staf atau cookie ujian tidak valid/kedaluwarsa; arahkan ke layar masuk. |
| `403` | `MEMBERSHIP_DEACTIVATED` | Keanggotaan guru/staf dinonaktifkan Admin (`SEC-001`); hentikan akses segera. |
| `403` | `FORBIDDEN_ROLE` | Peran aktif tidak berwenang (mis. Pengawas Ruang A mencoba akses Ruang B). |
| `404` | `NOT_FOUND` | Entitas tidak ditemukan atau berada di luar `tenant_id` pemanggil (*fail-closed*). |
| `409` | `DEVICE_MISMATCH` | Siswa mencoba membuka ujian dari perangkat ke-2 tanpa `Reset Perangkat` (`SEC-001`). |
| `409` | `DUPLICATE_CONFLICT` | Konflik data unik (mis. kode kelas/NIS duplikat atau siswa sudah mengumpulkan ujian). |
| `422` | `EXAM_LOCKED` | Sesi ujian siswa berstatus `LOCKED` (3-strike); tolak pembaruan jawaban hingga dibuka guru. |
| `422` | `LATE_CUTOFF` | Sinkronisasi jawaban offline melewati batas `server_ends_at + grace_window_sec` (`FR-011`). |
| `422` | `INVALID_FILE_TYPE` | Ekstensi/MIME/*magic bytes* berkas unggahan tidak sah (`SEC-004`). |
| `422` | `TENANT_QUOTA_EXCEEDED` | Batas guru, unit AI, atau peserta serentak paket terlampaui (`FR-005`). |
| `429` | `RATE_LIMIT_EXCEEDED` | Batas laju permintaan terlampaui; sertakan header `Retry-After` (detik). |
| `502` | `AI_PROVIDER_ERROR_REFUNDED` | Penyedia LLM gagal/*timeout*; kuota `1 unit AI` otomatis dikembalikan (`FR-005`). |

### 1.4 Konvensi Idempotensi & Paginasi
* **Idempotensi:** Endpoint mutasi kritikal (`POST /api/v1/billing/transactions`, `POST /api/v1/curriculum/documents/generate`, `POST /api/v1/question-banks/:id/generate-ai`) menerima header opsional `Idempotency-Key` (UUID) untuk mencegah pemotongan kuota/tagihan ganda akibat klik berulang. Sinkronisasi ujian siswa menggunakan `client_seq` monotonik per `(attempt_id, session_question_id)`.
* **Paginasi:** Endpoint daftar besar (Bank Soal, Dokumen, Log Audit) menggunakan *cursor-based pagination* (`?cursor=<uuid>&limit=20`, maks. `100`).

---

## 2. Katalog Endpoint per Modul Domain

### 2.1 Identitas, Tenant & Multi-Peran (`FR-001`, `FR-002`, `SEC-001`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `POST /api/auth/*` | Public / Staff | Handler standar **Better Auth** (sign-in, sign-out, verifikasi email, reset password) di skema `lokaajar`. |
| `POST /api/v1/tenants/register` | Public | Mendaftarkan instansi sekolah/bimbel baru + akun `SCHOOL_ADMIN` + aktivasi **Uji Coba 30 Hari (100 unit AI)**. |
| `GET /api/v1/tenant/me` | Staff (Semua) | Mengembalikan profil sekolah, peran pengguna aktif, daftar peran tersedia, dan ringkasan kuota paket. |
| `PATCH /api/v1/tenant/settings` | `SCHOOL_ADMIN` | Memperbarui nama sekolah, NPSN, alamat, kepala sekolah, NIP, tahun ajaran aktif, dan pengaturan *Kode Gabung Sekolah*. |
| `POST /api/v1/tenant/letterhead-logo` | `SCHOOL_ADMIN` | Mengunggah logo kop surat (`multipart/form-data`, ≤2 MB, PNG/JPG/WebP) ke bucket privat `lokaajar-files`. |
| `POST /api/v1/auth/switch-role` | Staff (Semua) | Mengganti `active_role` pada sesi aktif (`SCHOOL_ADMIN ↔ TEACHER ↔ PROCTOR`) setelah verifikasi `tenant_memberships`. |
| `GET /api/v1/tenant/members` | `SCHOOL_ADMIN` | Daftar staf/guru beserta larik perannya (`roles[]`) dan status aktif. |
| `POST /api/v1/tenant/members` | `SCHOOL_ADMIN` | Menambah/mengundang guru baru (menegakkan batas `max_teachers` paket). |
| `PATCH /api/v1/tenant/members/:id` | `SCHOOL_ADMIN` | Mengubah kombinasi peran (`roles[]`) atau menonaktifkan keanggotaan (`is_active: false`); dicatat ke `tenant_audit_logs`. |

### 2.2 Kelas, Mapel & Impor Massal Siswa (`FR-003`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET / POST /api/v1/classrooms` | Admin / Guru (Read) | Daftar dan pembuatan rombongan belajar (`name`, `grade_level`, `phase`, `academic_year_id`). |
| `GET / POST /api/v1/subjects` | Admin / Guru (Read) | Daftar dan pembuatan mata pelajaran beserta `default_kktp`. |
| `GET /api/v1/students` | Admin / Guru | Daftar siswa per `classroom_id` (tanpa informasi akun login). |
| `GET /api/v1/students/import-template` | `SCHOOL_ADMIN` | Mengunduh template `.xlsx` resmi untuk impor siswa. |
| `POST /api/v1/students/import/preview` | `SCHOOL_ADMIN` | Mengunggah `.xlsx` (≤5 MB, ≤1.000 baris); memvalidasi tiap baris dan mengembalikan ringkasan `valid_rows` & `invalid_rows[]` beserta alasan per nomor baris (belum menulis ke DB). |
| `POST /api/v1/students/import/commit` | `SCHOOL_ADMIN` | Menyimpan hasil pratinjau yang valid ke tabel `students` dalam 1 transaksi atomik. |

### 2.3 Referensi Kurikulum, Dokumen AI & Pustaka Bersama (`FR-004`, `FR-006`–`FR-008`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET /api/v1/curriculum/cp-references` | Staff | Mengambil referensi resmi CP & *8 Dimensi Profil Lulusan* Permendikdasmen 13/2025 berdasarkan `?level=&phase=&subject=` (0 kuota AI). |
| `GET /api/v1/curriculum/documents` | Staff | Daftar dokumen (`?scope=mine|shared_library&doc_type=&subject_id=`). |
| `POST /api/v1/curriculum/documents/generate` | `TEACHER` | Membuat draf Prota/Promes/ATP/RPM/Modul Ajar/LKPD via `ai-gateway` (*PII-scrubbed*, reservasi atomik `1 unit AI`, hitung JP deterministik). Mengembalikan dokumen dengan `is_ai_draft: true`. |
| `GET / PATCH / DELETE /api/v1/curriculum/documents/:id` | `TEACHER` / `SCHOOL_ADMIN` (Read) | Membaca, menyunting isi dokumen terstruktur, menandai `reviewed_by_teacher: true`, atau mengubah visibilitas (`PRIVATE` / `SHARED_LIBRARY`). |
| `POST /api/v1/curriculum/documents/:id/clone` | `TEACHER` | Menyalin dokumen dari `Pustaka Bersama` ke `Dokumen Saya` dalam tenant yang sama. |
| `GET /api/v1/curriculum/documents/:id/export` | Staff | Ekspor dokumen (`?format=docx|pdf`) lengkap dengan kop sekolah dan blok tanda tangan (`FR-007`). |

### 2.4 Bank Soal & Impor Word/Excel (`FR-009`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET / POST /api/v1/question-banks` | `TEACHER` / Admin (Read) | Daftar dan pembuatan wadah Bank Soal per mapel/fase. |
| `GET / POST /api/v1/question-banks/:bankId/questions` | `TEACHER` | Daftar butir soal (filter `question_type`, `topic_tag`, `difficulty_label`) dan pembuatan soal manual (4 tipe: `MCQ`, `SHORT_ANSWER`, `MATCHING`, `ESSAY`). |
| `PATCH / DELETE /api/v1/questions/:id` | `TEACHER` | Menyunting atau menghapus butir soal (tidak memengaruhi *snapshot* soal pada ujian yang sudah berjalan). |
| `POST /api/v1/questions/:id/media` | `TEACHER` | Mengunggah gambar soal (≤1 MB, PNG/JPG/WebP) ke `lokaajar-files`. |
| `POST /api/v1/question-banks/:bankId/import/preview` | `TEACHER` | Validasi berkas `.xlsx`/`.docx` (≤5 MB, ≤200 soal, **0 unit AI**) dan pratinjau error per nomor soal. |
| `POST /api/v1/question-banks/:bankId/import/commit` | `TEACHER` | Menyimpan soal hasil impor yang valid ke Bank Soal. |
| `POST /api/v1/question-banks/:bankId/generate-ai` | `TEACHER` | Menghasilkan hingga 20 draf soal AI dari topik/CP (`1 unit AI` atomik, *PII-scrubbed*, otomatis ditandai `source: AI_DRAFT`). |

### 2.5 Manajemen Ujian, PTS/PAS & Layar Pantau Pengawas (`FR-010`, `FR-012`, `FR-013`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET / POST /api/v1/exam-events` | `SCHOOL_ADMIN` | Membuat dan mengelola acara PTS/PAS satu sekolah (`FR-013`). |
| `GET / POST /api/v1/exam-sessions` | `TEACHER` / `SCHOOL_ADMIN` | Membuat sesi ujian kelas atau ruang PTS/PAS (durasi, mode ketat, 3-strike, acak soal/opsi, KKTP, PIN, penetapan `proctor_id`). |
| `POST /api/v1/exam-sessions/:id/publish` | `TEACHER` / `SCHOOL_ADMIN` | Mengunci *snapshot* butir soal ke `exam_session_questions`, menerbitkan `session_code` & `active_token`, serta mengubah status ke `OPEN`. |
| `POST /api/v1/exam-sessions/:id/rotate-token` | `SCHOOL_ADMIN` / `PROCTOR` | Menerbitkan ulang Token Sesi 6 karakter untuk ruang PTS/PAS. |
| `GET /api/v1/exam-sessions/:id/monitor` | `TEACHER` (pemilik) / `PROCTOR` (ruang terkait) / Admin | Endpoint *polling* 10 detik untuk `SCR-08`: mengembalikan ringkasan 5 metrik (`working`, `away`, `locked`, `poor_signal`, `submitted`) dan daftar peserta lengkap dengan `strike_count`, `total_away_seconds`, dan `last_heartbeat_at`. |
| `POST /api/v1/exam-sessions/:id/attempts/:attemptId/unlock` | `TEACHER` / `PROCTOR` | Membuka status `LOCKED` → `IN_PROGRESS` tanpa menghapus jawaban; mencatat aksi ke `exam_proctor_logs`. |
| `POST /api/v1/exam-sessions/:id/attempts/:attemptId/force-submit` | `TEACHER` / `PROCTOR` | Mengumpulkan paksa ujian siswa dan memicu penilaian otomatis. |
| `POST /api/v1/exam-sessions/:id/attempts/:attemptId/reset-device` | `TEACHER` / `PROCTOR` | Membatalkan `device_token_hash` lama agar siswa dapat melanjutkan ujian di perangkat pengganti. |
| `POST /api/v1/exam-sessions/:id/attempts/:attemptId/extra-time` | `TEACHER` / `PROCTOR` | Menambah `extra_time_seconds` darurat dengan catatan alasan wajib di `exam_proctor_logs`. |
| `POST /api/v1/exam-sessions/:id/students/:studentId/mark-absent` | `TEACHER` / `PROCTOR` | Menandai siswa terdaftar tidak hadir (`status: ABSENT` pada `exam_attempts`) dan mencatat kejadian `MARKED_ABSENT` di `exam_proctor_logs` untuk pengisian otomatis *Berita Acara* (`FR-013`). |
| `GET /api/v1/exam-sessions/:id/print` | `SCHOOL_ADMIN` / `PROCTOR` | Menghasilkan PDF siap cetak berkop sekolah (`?doc=participant_cards|attendance_sheet|minutes_berita_acara`). |

### 2.6 Runner Ujian Siswa & Protokol Sinkronisasi Offline (`FR-010`, `FR-011`, `FR-012`, `NFR-003`)

#### A. `POST /api/v1/student/exam/lookup` (`Auth: Public`, Rate-Limited)
Memvalidasi `session_code` + `pin` (dan `active_token` jika PTS/PAS), lalu mengembalikan metadata sesi dan daftar nama siswa kelas (`id`, `full_name` — tanpa NIS/PII sensitif lain) untuk dipilih siswa pada `SCR-12`.

#### B. `POST /api/v1/student/exam/join` (`Auth: Public`, Rate-Limited)
Mengikat 1 perangkat siswa ke sesi ujian, menetapkan `HttpOnly` cookie *Exam Session JWT*, dan mengirimkan *snapshot* soal acak (**tanpa kunci jawaban**, `SEC-003`) untuk disimpan di **IndexedDB**.

**Contoh Request:**
~~~json
{
  "session_code": "IPA8-94K2",
  "pin": "4821",
  "active_token": "X7M9P2",
  "student_id": "01937c10-..."
}
~~~

**Contoh Response (`200 OK` + `Set-Cookie: lokaajar_exam_session=...; HttpOnly; Secure; SameSite=Lax`):**
~~~json
{
  "ok": true,
  "request_id": "01937c8b-...",
  "data": {
    "attempt_id": "01937c8b-...",
    "status": "IN_PROGRESS",
    "server_time_utc": "2026-11-30T01:00:00.000Z",
    "server_ends_at": "2026-11-30T01:40:00.000Z",
    "grace_window_sec": 30,
    "strict_mode": true,
    "max_strikes": 3,
    "strike_count": 0,
    "questions": [
      {
        "session_question_id": "01937c20-...",
        "order_index": 1,
        "question_type": "MCQ",
        "stem_html": "<p>Jika batang tumbuhan mengalami gangguan...</p>",
        "media_signed_url": null,
        "options": [
          { "key": "B", "label_html": "<p>Daun tidak mendapatkan pasokan air</p>" }
        ]
      }
    ],
    "restored_answers": []
  }
}
~~~

#### C. `POST /api/v1/student/exam/sync` (`Auth: Student Exam Cookie`, Idempoten)
Dipanggil berkala setiap `10 + random(0..5)` detik dan segera saat `window.online`. Mengirim hanya jawaban `dirty = true` dari `IndexedDB` beserta kejadian pelanggaran lokal yang belum tersinkron.

**Contoh Request:**
~~~json
{
  "client_sent_at": "2026-11-30T01:12:14.000Z",
  "network_status": "ONLINE",
  "answers": [
    {
      "session_question_id": "01937c20-...",
      "client_seq": 4,
      "answer_payload": { "selected_key": "B" },
      "is_flagged_unsure": false
    }
  ],
  "proctor_events": [
    {
      "client_event_id": "evt-001",
      "event_type": "PAGE_EXIT",
      "duration_seconds": 3,
      "occurred_at": "2026-11-30T01:12:08.000Z"
    }
  ]
}
~~~

**Contoh Response (`200 OK`):**
~~~json
{
  "ok": true,
  "request_id": "01937c90-...",
  "data": {
    "server_time_utc": "2026-11-30T01:12:14.210Z",
    "server_ends_at": "2026-11-30T01:40:00.000Z",
    "attempt_status": "IN_PROGRESS",
    "strike_count": 1,
    "acked_sequences": {
      "01937c20-...": 4
    },
    "acked_event_ids": ["evt-001"]
  }
}
~~~
* **Aturan Penolakan Deterministik:** Jika `attempt_status` di server adalah `LOCKED`, endpoint tetap mengembalikan status terbaru (agar klien mendeteksi ketika guru menekan `Buka Kunci`), namun **tidak menulis** `answers` baru dan mengembalikan peringatan `EXAM_LOCKED`. Jika `server_now_utc > server_ends_at + grace_window_sec`, endpoint mengembalikan `HTTP 422 LATE_CUTOFF`.

#### D. `POST /api/v1/student/exam/submit` (`Auth: Student Exam Cookie`)
Mengirim sisa jawaban terakhir (jika masih dalam batas waktu + *grace window*), mengubah status attempt menjadi `SUBMITTED`, menjalankan penilaian objektif otomatis, dan mengembalikan skor hanya jika `show_score_to_student = true`.

### 2.7 Hasil Ujian, Koreksi Esai & Analisis Butir Soal CTT (`FR-014`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET /api/v1/exam-sessions/:id/results` | `TEACHER` / `SCHOOL_ADMIN` | Rekap nilai seluruh peserta (`auto_score`, `manual_essay_score`, `final_score_100`, `essay_review_status`, `strike_count`, `total_away_seconds`). |
| `GET /api/v1/exam-sessions/:id/attempts/:attemptId/essays` | `TEACHER` | Membaca daftar jawaban esai siswa beserta rubrik penskoran untuk panel koreksi manual (`SCR-09`). |
| `PATCH /api/v1/exam-sessions/:id/attempts/:attemptId/essays` | `TEACHER` | Menyimpan skor manual tiap butir esai, menghitung ulang `final_score_100`, dan memicu pembaruan statistik CTT. |
| `GET /api/v1/exam-sessions/:id/analysis` | `TEACHER` / `SCHOOL_ADMIN` | Mengembalikan hasil psikometri CTT deterministik (`sample_size_n`, `small_sample_warning`, `mean`, `reliability_coeff`, `items_metrics[]` berisi $P$, $D$, distribusi pengecoh, rekomendasi `REUSE`/`FIX`/`REPLACE`, serta daftar siswa `TUNTAS` & `REMEDIAL` beserta topik belum dikuasai). |
| `GET /api/v1/exam-sessions/:id/analysis/export` | `TEACHER` / `SCHOOL_ADMIN` | Ekspor laporan analisis (`?format=pdf|xlsx`) berkop sekolah + tanda tangan. |

### 2.8 Buku Nilai, Presensi & Ekspor Format e-Rapor (`FR-015`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET /api/v1/gradebook` | `TEACHER` / Admin | Mengambil grid Buku Nilai berdasarkan `?classroom_id=&subject_id=&academic_year_id=&semester=`. |
| `POST /api/v1/gradebook/columns` | `TEACHER` | Menambah kolom penilaian baru (`HARIAN`/`TUGAS`/`SUMATIF`/`PAS`). |
| `POST /api/v1/gradebook/columns/:colId/pull-exam` | `TEACHER` | Menarik `final_score_100` dari `exam_session_id` terpilih ke kolom Buku Nilai secara atomik (`overwrite: boolean`, default `false`). |
| `PATCH /api/v1/gradebook/entries/batch` | `TEACHER` | Menyimpan perubahan nilai sel secara massal (*inline spreadsheet edit*). |
| `GET /api/v1/gradebook/export` | `TEACHER` / Admin | Mengunduh `.xlsx` (`?format=erapor|full_recap`) dengan pencegahan *Excel Formula Injection* (`SEC-004`). |
| `GET / POST /api/v1/attendance/sessions` | `TEACHER` | Membuat sesi pertemuan presensi dan menyimpan status kehadiran (`HADIR`/`SAKIT`/`IZIN`/`ALPA`) per kelas. |

### 2.9 3 Mode Permainan Kelas & Protokol Supabase Realtime (`FR-016`)

#### A. Kontrak REST API Permainan
| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `POST /api/v1/games/sessions` | `TEACHER` | Membuat sesi game baru dari `bank_id` (`QUIZ_LIVE`, `QUIZ_HOMEWORK`, `TUG_OF_WAR`, `COOP_CHALLENGE`) dan mengembalikan `room_code` serta nama kanal `lokaajar:game:{id}`. |
| `POST /api/v1/games/join` | Public (Rate-Limited) | Siswa bergabung menggunakan `room_code` + `display_name` (atau `student_id`); mengembalikan `game_participant_token` dan penetapan tim (`A`/`B`/`COOP`). |
| `POST /api/v1/games/sessions/:id/control` | `TEACHER` (Host) | Kendali state host (`START`, `NEXT_QUESTION`, `PAUSE`, `FINISH`); memvalidasi transisi dan menyiarkan *event* ke kanal Realtime. |
| `POST /api/v1/games/sessions/:id/answer` | Game Participant Token | Siswa mengirim pilihan jawaban (`question_id`, `selected_key`); backend memvalidasi kebenaran soal (mencegah manipulasi skor klien, `SEC-003`), mencatat ke `game_responses`, menghitung ulang skor/posisi tali/HP bos, lalu menyiarkan *state delta* ke Supabase Realtime. |
| `GET /api/v1/games/sessions/:id/summary` | `TEACHER` | Papan skor akhir dan daftar **"Topik / Soal Paling Banyak Dijawab Salah"** untuk dibahas di kelas. |

#### B. Kontrak Kanal Supabase Realtime (`lokaajar:game:{sessionId}`)
* **Presence Payload (Siswa & Host):** `{ participant_id, display_name, team_side, is_host }` — dipakai lobby proyektor untuk menampilkan jumlah peserta daring.
* **Broadcast Events (Hanya Disiarkan oleh Backend/Host Resmi):**
  * `GAME_STATE_CHANGED`: `{ status, current_question_index, question_payload_without_key, round_ends_at_utc }`
  * `SCORE_DELTA_UPDATE`:
    * *Kuis Serentak:* `{ top_leaderboard: [{ display_name, total_score }], answered_count }`
    * *Tarik Tambang Tim:* `{ rope_position: -100..100, team_a_avg_pull, team_b_avg_pull, strongest_puller }`
    * *Tantangan Kelas:* `{ boss_hp_current, boss_hp_max, last_hit_damage, is_critical }`
  * `GAME_FINISHED`: `{ final_leaderboard, hardest_question_ids }`
* **Aturan Koneksi:** Klien wajib memanggil `unsubscribe()` otomatis saat menerima `GAME_FINISHED` atau saat halaman ditutup untuk menghemat kuota koneksi Supabase bersama (`ARCHITECTURE.md` §5).

### 2.10 Langganan, Kuota AI, Pembayaran & Privasi Data (`FR-005`, `SEC-006`)

| Method & Path | Auth & Peran | Tujuan & Kontrak Ringkas |
| :--- | :--- | :--- |
| `GET /api/v1/billing/summary` | `SCHOOL_ADMIN` | Paket aktif, sisa unit AI, kuota guru, riwayat `ai_quota_ledger`, dan daftar transaksi. |
| `POST /api/v1/billing/transactions` | `SCHOOL_ADMIN` | Membuat transaksi peningkatan paket atau top-up `+100 unit AI` (`VA_SANDBOX`, `QRIS_SANDBOX`, atau `DEMO_SIMULATION`). |
| `POST /api/v1/billing/webhooks/:provider` | Webhook Signature | Memverifikasi tanda tangan penyedia pembayaran (atau konfirmasi simulasi demo) lalu mengaktifkan paket/menambah unit AI secara idempoten. |
| `GET /api/v1/billing/transactions/:id/document` | `SCHOOL_ADMIN` | Mengunduh PDF resmi (`?doc=quotation|invoice|receipt_spj`). |
| `GET /api/v1/privacy/dpa-template` | `SCHOOL_ADMIN` | Mengunduh dokumen **School Data Processing Agreement (DPA)** sesuai UU PDP / PP 33/2026 (`SEC-006`). |
| `POST /api/v1/privacy/export-tenant-data` | `SCHOOL_ADMIN` | Menghasilkan paket arsip ekspor data sekolah (rekap nilai, dokumen, metadata). |
| `POST /api/v1/privacy/request-deletion` | `SCHOOL_ADMIN` | Meminta penghapusan data tenant (*Right to Erasure*, memerlukan konfirmasi ulang kata sandi → status `DELETION_PENDING` 7 hari, dicatat di `tenant_audit_logs`). |

### 2.11 Kesehatan Sistem (`NFR-008`, `OPS-005`)

* **`GET /api/health` (`Auth: Public`):**
  * Mode default (`?probe=live`): *Liveness check* ringan (`HTTP 200`, tanpa kueri DB).
  * Mode kesiapan (`?probe=ready`): Memverifikasi konektivitas ke skema `lokaajar` di Supabase (kueri ringan `SELECT 1`) dan mengembalikan `HTTP 200` (`status: "ready"`) atau `HTTP 503` (`status: "degraded"`) tanpa membocorkan detail kredensial/host.

---

## 3. Aturan Validasi Zod & Keamanan Payload (`SEC-004`, `SEC-005`)

1. **Strict Schema Validation:** Seluruh *body* dan *query* API divalidasi dengan `z.object(...).strict()` (menolak field asing tak dikenal).
2. **Sanitasi HTML Server-Side:** Field `stem_html`, `options[].label_html`, dan blok teks kaya `curriculum_documents.content_json` disanitasi di server sebelum masuk ke database.
3. **Larangan Field Sensitif di Respons Siswa:** Serializer khusus siswa (`serializeStudentExamPayload`) secara eksplisit hanya memilih (*allowlist*) field soal dan opsi—mustahil membocorkan `answer_key_json`, `rubric_text`, atau data siswa lain.
4. **Pemisahan Payload AI:** Endpoint yang memanggil `ai-gateway` wajib memvalidasi bahwa input hanya berasal dari metadata kurikulum/bank soal dan melewati *PII-Scrubbing Filter* sebelum dikirim ke Vercel AI SDK.

---

## 4. Matriks Keterlacakan Kontrak API (*Traceability Matrix*)

| ID Kebutuhan | Endpoint Terkait | Dokumen Uji Lanjutan |
| :--- | :--- | :--- |
| `FR-001`, `FR-002`, `SEC-001` | `/api/auth/*`, `/api/v1/tenants/register`, `/api/v1/auth/switch-role`, `/api/v1/tenant/members*` | `TESTING_STRATEGY.md` (`TEST-002`) |
| `FR-003`, `SEC-004` | `/api/v1/students/import/preview`, `/api/v1/students/import/commit` | `TESTING_STRATEGY.md` (`TEST-005`) |
| `FR-004`, `FR-006`–`FR-008`, `SEC-005` | `/api/v1/curriculum/cp-references`, `/api/v1/curriculum/documents*` | `TESTING_STRATEGY.md` (`TEST-006`) |
| `FR-009` | `/api/v1/question-banks*`, `/api/v1/questions*` | `TESTING_STRATEGY.md` (`TEST-005`) |
| `FR-010`–`FR-013`, `NFR-002`, `NFR-003`, `SEC-003` | `/api/v1/exam-sessions*`, `/api/v1/student/exam/{lookup,join,sync,submit}` | `TESTING_STRATEGY.md` (`TEST-004`, `TEST-007`) |
| `FR-014` | `/api/v1/exam-sessions/:id/{results,essays,analysis*}` | `TESTING_STRATEGY.md` (`TEST-001`) |
| `FR-015` | `/api/v1/gradebook*`, `/api/v1/attendance/sessions` | `TESTING_STRATEGY.md` (`TEST-005`) |
| `FR-016` | `/api/v1/games/*` + kanal `lokaajar:game:{sessionId}` | `TESTING_STRATEGY.md` (`TEST-008`) |
| `FR-005`, `SEC-006`, `NFR-008` | `/api/v1/billing/*`, `/api/v1/privacy/*`, `/api/health` | `TESTING_STRATEGY.md` (`TEST-003`, `TEST-005`) |