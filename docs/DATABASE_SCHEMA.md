# DATABASE_SCHEMA.md — Desain Skema Database & Strategi Koeksistensi Supabase: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `DESIGN.md` (v0.1.0 — `APPROVED`), `ARCHITECTURE.md` (v0.1.1 — `APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Strategi Koeksistensi Supabase Bersama (`NFR-004`)

Dokumen ini mendefinisikan model data relasional, strategi isolasi skema pada **instance Supabase bersama (*shared Supabase instance*)**, kebijakan *Row-Level Security (RLS)* multi-tenant, strategi *indexing*, aturan migrasi aman, serta pemisahan *system seed* dan *test fixture* untuk **LokaAjar Phase 1 MVP**.

### 1.1 Aturan Isolasi Antar-Proyek (*Multi-Project Coexistence*)
Karena instance Supabase PostgreSQL yang digunakan telah menampung proyek portofolio lain (`Approved Decision`), LokaAjar mematuhi aturan berikut:
1. **Skema Kustom Terdedikasi (`DB_SCHEMA`):** Seluruh tabel, tipe `enum`, fungsi bantu, indeks, dan kebijakan RLS LokaAjar wajib berada di dalam skema PostgreSQL terpisah yang dikonfigurasi melalui variabel lingkungan `DB_SCHEMA`:
   * Produksi: `lokaajar`
   * Pengembangan (*development*): `lokaajar_dev` (atau PostgreSQL lokal via Docker)
   * Pratinjau (*staging*): `lokaajar_staging`
   * Pengujian (*test*): `lokaajar_test` (atau PostgreSQL lokal / *ephemeral container* CI)
2. **Tabel Pelacak Migrasi Terisolasi:** Histori migrasi Drizzle ORM dikonfigurasi secara eksplisit di dalam skema target (mis. `lokaajar.__drizzle_migrations`), bukan di skema `public` atau `drizzle` global, sehingga tidak pernah bentrok dengan migrasi proyek lain.
3. **Nol Interaksi dengan Skema Proyek Lain:** Aplikasi, skrip migrasi, dan skrip *seed* LokaAjar **dilarang keras** membaca, menulis, mengubah, atau menghapus objek apa pun di skema `public` maupun `auth` bawaan Supabase.
4. **Opsi Cadangan (*Fallback*):** Seluruh definisi skema di lapisan ORM menggunakan abstraksi pembangun skema tunggal (`DB_SCHEMA`). Jika suatu saat dijalankan pada lingkungan yang melarang pembuatan *custom schema*, abstraksi dapat dialihkan ke mode *table prefix* (`lokaajar_*`) tanpa mengubah logika bisnis.
5. **Konvensi Penamaan & Kunci Utama:**
   * Seluruh nama tabel dan kolom menggunakan `snake_case`.
   * Kunci utama (`id`) menggunakan **UUIDv7** (terurut secara kronologis untuk efisiensi B-Tree index dan mencegah enumerasi ID).
   * Seluruh kolom stempel waktu menggunakan `timestamptz` (UTC).

---

## 2. Diagram Relasi Entitas Tingkat Tinggi (*Conceptual ERD*)

~~~text
[GLOBAL / SYSTEM SEED — Tanpa tenant_id]
  subscription_plans ──< tenant_subscriptions
  curriculum_cp_references ──< curriculum_documents

[TENANT & IDENTITAS — Di dalam skema lokaajar]
  tenants ──┬──< academic_years
            ├──< tenant_memberships >── auth_users ──< auth_sessions / auth_accounts
            ├──< classrooms ──┬──< students (Tanpa akun permanen)
            │                 ├──< attendance_sessions ──< attendance_records
            │                 └──< gradebook_columns ──< gradebook_entries
            ├──< subjects
            ├──< tenant_subscriptions ──< payment_transactions
            ├──< ai_quota_ledger
            └──< tenant_audit_logs

[KURIKULUM & BANK SOAL]
  tenants ──┬──< curriculum_documents (Prota/Promes/ATP/RPM/LKPD)
            └──< question_banks ──< questions (PG/Isian/Menjodohkan/Esai)

[MESIN UJIAN, PTS/PAS & PSIKOMETRI CTT]
  exam_events (PTS/PAS) ──< exam_sessions ──┬──< exam_session_questions (Snapshot)
                                            ├──< exam_attempts ──┬──< exam_answers (Idempoten)
                                            │                    └──< exam_proctor_logs
                                            └─── exam_item_analyses (CTT & KKTP)

[3 MODE PERMAINAN KELAS]
  question_banks ──< game_sessions ──┬──< game_participants
                                     └──< game_responses
~~~

---

## 3. Katalog Entitas & Spesifikasi Tabel

Seluruh tabel berikut berada di dalam skema `DB_SCHEMA` (default: `lokaajar`). Kolom `created_at` (`timestamptz`, default `now()`) dan `updated_at` (`timestamptz`) berlaku pada seluruh tabel mutabel kecuali tabel log *append-only*.

### 3.1 Kelompok A — Referensi Global (*System Seed*, Read-Only bagi Tenant)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`subscription_plans`** | Definisi tier paket komersial (`FR-005`). | `id` (PK), `code` (`TRIAL`/`HEMAT`/`STANDAR`/`BESAR`), `name`, `price_monthly_idr`, `price_yearly_idr`, `max_teachers`, `monthly_ai_units`, `max_concurrent_exam`, `is_active` | Tanpa `tenant_id`. Diisi via *system seed* deterministik. |
| **`curriculum_cp_references`** | Basis data resmi CP & 8 Dimensi Profil Lulusan Permendikdasmen 13/2025 (`FR-004`). | `id` (PK), `regulation_code` (`PERMENDIKDASMEN_13_2025`), `education_level` (`SD`/`SMP`/`SMA`/`SMK`), `phase` (`A`–`F`), `subject_name`, `element_name`, `cp_text`, `graduate_dimensions` (`jsonb`), `version` | Tanpa `tenant_id`. Read-only bagi seluruh tenant; mudah diperbarui terpusat jika regulasi berubah. |

### 3.2 Kelompok B — Autentikasi Terisolasi (*Better Auth* di Skema `lokaajar`)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`auth_users`** | Akun permanen staf sekolah (Admin/Guru/Pengawas) (`FR-002`). | `id` (PK), `email` (UNIQUE), `email_verified` (`boolean`), `name`, `password_hash`, `avatar_path` | **Siswa tidak pernah masuk tabel ini.** Terpisah total dari `auth.users` Supabase. |
| **`auth_sessions`** | Sesi login aktif staf. | `id` (PK), `user_id` (FK → `auth_users`), `token_hash` (UNIQUE), `active_tenant_id`, `active_role`, `expires_at`, `ip_address`, `user_agent` | Menyimpan konteks peran aktif untuk *Role Switcher* instan (`FR-002`). |
| **`auth_accounts`** | Kredensial & penyedia login (Email/Password atau OAuth masa depan). | `id` (PK), `user_id` (FK → `auth_users`), `provider_id`, `account_id`, `password_hash` | Standar adapter Better Auth. |
| **`auth_verifications`** | Token verifikasi email & reset kata sandi. | `id` (PK), `identifier`, `value_hash`, `expires_at` | Kedaluwarsa singkat & sekali pakai. |

### 3.3 Kelompok C — Tenant, Struktur Sekolah & Langganan (`FR-001`–`FR-003`, `FR-005`)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`tenants`** | Profil instansi sekolah / bimbel. | `id` (PK), `name`, `institution_type` (`SEKOLAH`/`BIMBEL`), `levels` (`text[]`), `npsn` (nullable), `address`, `principal_name`, `principal_nip`, `letterhead_logo_path`, `join_code` (UNIQUE, nullable), `join_code_enabled` (`boolean`), `status` (`ACTIVE`/`SUSPENDED`/`DELETION_PENDING`) | Akar isolasi multi-tenant. `letterhead_logo_path` merujuk ke bucket `lokaajar-files`. |
| **`tenant_memberships`** | Relasi 1 email multi-peran per sekolah (`FR-002`). | `id` (PK), `tenant_id` (FK), `user_id` (FK → `auth_users`), `roles` (`text[]` berisi `SCHOOL_ADMIN`, `TEACHER`, `PROCTOR`), `nip_or_id`, `is_active` | `UNIQUE(tenant_id, user_id)`. Menggantikan *workaround* `+guru`. |
| **`academic_years`** | Tahun ajaran & semester aktif per sekolah. | `id` (PK), `tenant_id` (FK), `label` (mis. `2026/2027`), `active_semester` (`1`/`2`), `is_current` (`boolean`) | Maksimal 1 baris `is_current = true` per `tenant_id` (*partial unique index*). |
| **`classrooms`** | Daftar rombongan belajar / kelas. | `id` (PK), `tenant_id` (FK), `academic_year_id` (FK), `name` (mis. `VIII A`), `grade_level`, `phase` (`A`–`F`), `homeroom_teacher_id` (FK → `auth_users`, nullable) | `UNIQUE(tenant_id, academic_year_id, name)`. |
| **`subjects`** | Daftar mata pelajaran di sekolah. | `id` (PK), `tenant_id` (FK), `code`, `name`, `default_kktp` (`numeric(5,2)`, default `75.00`) | `UNIQUE(tenant_id, name)`. |
| **`students`** | Daftar siswa per kelas (tanpa akun login). | `id` (PK), `tenant_id` (FK), `classroom_id` (FK), `full_name`, `student_number` (NIS/NISN opsional), `gender` (`L`/`P`, nullable), `is_active` (`boolean`) | `UNIQUE(tenant_id, student_number)` jika tidak null. Data PII ini **dilarang** dikirim ke LLM (`NFR-005`). |
| **`tenant_subscriptions`** | Status paket & kuota aktif sekolah. | `id` (PK), `tenant_id` (FK), `plan_id` (FK → `subscription_plans`), `billing_cycle` (`TRIAL`/`MONTHLY`/`YEARLY`), `status` (`ACTIVE`/`EXPIRED`/`CANCELLED`), `current_period_start`, `current_period_end`, `ai_units_balance` (`int`), `auto_renew` (`boolean`, default `false`) | `auto_renew = false` menegakkan aturan tanpa tagihan otomatis pasca uji coba (`FR-005`). |
| **`ai_quota_ledger`** | Buku besar transaksi kuota AI (*append-only*). | `id` (PK), `tenant_id` (FK), `user_id` (FK), `delta_units` (`int`: `-1` reservasi, `+1` rollback, `+100` top-up), `reason` (`DOC_GEN`/`QUESTION_GEN`/`GAME_GEN`/`ROLLBACK_FAILURE`/`TOPUP`/`CYCLE_RESET`), `reference_id`, `created_at` | Menjamin auditabilitas dan *rollback* atomik bila API AI gagal (`FR-005`, `NFR-007`). |
| **`payment_transactions`** | Catatan tagihan, simulasi VA/QRIS & SPJ. | `id` (PK), `tenant_id` (FK), `invoice_number` (UNIQUE), `tx_type` (`SUBSCRIPTION`/`AI_TOPUP`), `amount_idr` (`int`), `payment_channel` (`VA_SANDBOX`/`QRIS_SANDBOX`/`DEMO_SIMULATION`), `status` (`PENDING`/`PAID`/`EXPIRED`/`FAILED`), `paid_at`, `metadata` (`jsonb`) | Menjadi sumber cetak PDF Invoice & Kwitansi SPJ (`FR-005`). |

### 3.4 Kelompok D — Administrasi Kurikulum & Bank Soal (`FR-006`–`FR-009`)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`curriculum_documents`** | Dokumen Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD. | `id` (PK), `tenant_id` (FK), `author_id` (FK → `auth_users`), `academic_year_id` (FK), `subject_id` (FK), `cp_reference_id` (FK, nullable), `parent_doc_id` (FK self, nullable), `doc_type` (`PROTA`/`PROMES`/`ATP`/`RPM`/`MODUL_AJAR`/`LKPD`), `title`, `grade_phase`, `effective_weeks` (`int`), `jp_per_week` (`int`), `total_jp` (`int`), `pedagogy_model`, `graduate_dimensions` (`text[]`), `facility_context`, `content_json` (`jsonb`), `is_ai_draft` (`boolean`), `reviewed_by_teacher` (`boolean`), `visibility` (`PRIVATE`/`SHARED_LIBRARY`) | `total_jp` dihitung deterministik di backend. `parent_doc_id` menautkan Prota → Promes → ATP → RPM → LKPD. |
| **`question_banks`** | Wadah pengelompokan soal per guru/mapel. | `id` (PK), `tenant_id` (FK), `author_id` (FK), `subject_id` (FK), `title`, `grade_phase`, `visibility` (`PRIVATE`/`SHARED_LIBRARY`) | Memungkinkan pengelompokan paket soal sebelum dijadikan ujian atau game. |
| **`questions`** | Butir soal 4 tipe (`FR-009`). | `id` (PK), `tenant_id` (FK), `bank_id` (FK → `question_banks`), `question_type` (`MCQ`/`SHORT_ANSWER`/`MATCHING`/`ESSAY`), `topic_tag` (`text`, wajib untuk analisis materi KKTP), `difficulty_label` (`EASY`/`MEDIUM`/`HARD`), `weight` (`numeric(5,2)`, default `1.00`), `stem_html` (`text`, tersanitasi), `media_path` (nullable), `options_json` (`jsonb`), `answer_key_json` (`jsonb`), `rubric_text` (nullable), `source` (`MANUAL`/`IMPORT_EXCEL`/`IMPORT_WORD`/`AI_DRAFT`) | `options_json` & `answer_key_json` divalidasi ketat dengan skema Zod sesuai `question_type`. |

### 3.5 Kelompok E — Mesin Ujian, PTS/PAS & Psikometri CTT (`FR-010`–`FR-014`)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`exam_events`** | Wadah acara PTS/PAS satu sekolah (`FR-013`). | `id` (PK), `tenant_id` (FK), `academic_year_id` (FK), `title` (mis. `PTS Ganjil 2026/2027`), `start_date`, `end_date`, `status` (`DRAFT`/`ACTIVE`/`COMPLETED`) | Opsional (null untuk Ulangan Harian biasa yang dibuat langsung oleh guru). |
| **`exam_sessions`** | Sesi ujian kelas atau ruang PTS/PAS. | `id` (PK), `tenant_id` (FK), `exam_event_id` (FK, nullable), `classroom_id` (FK), `subject_id` (FK), `created_by` (FK → `auth_users`), `proctor_id` (FK → `auth_users`, nullable), `title`, `room_label` (nullable), `session_code` (UNIQUE, 6–8 karakter), `pin_hash` (`text`), `active_token` (6 karakter, untuk PTS/PAS), `duration_minutes` (`int`), `grace_window_sec` (`int`, default `30`), `scheduled_start_at`, `scheduled_end_at`, `strict_mode` (`boolean`, default `true`), `max_strikes` (`int`, default `3`), `shuffle_questions` (`boolean`), `shuffle_options` (`boolean`), `show_score_to_student` (`boolean`), `kktp_threshold` (`numeric(5,2)`, default `75.00`), `status` (`DRAFT`/`OPEN`/`CLOSED`/`ARCHIVED`) | `session_code` menjadi gerbang masuk QR/Kode siswa (`FR-010`). |
| **`exam_session_questions`** | *Snapshot* soal saat sesi ujian dipublikasikan. | `id` (PK), `tenant_id` (FK), `exam_session_id` (FK), `source_question_id` (FK, nullable), `order_index` (`int`), `question_snapshot_json` (`jsonb`), `weight` (`numeric(5,2)`) | **Integritas Data:** Menyunting soal di Bank Soal setelah ujian berjalan tidak akan merusak soal, kunci jawaban, atau analisis CTT ujian yang sudah/sedang berlangsung. |
| **`exam_attempts`** | Catatan pengerjaan per siswa pada 1 sesi ujian. | `id` (PK), `tenant_id` (FK), `exam_session_id` (FK), `student_id` (FK → `students`), `status` (`NOT_STARTED`/`IN_PROGRESS`/`LOCKED`/`SUBMITTED`/`ABSENT`), `device_token_hash` (`text`), `question_order_seed` (`int`), `server_started_at`, `server_ends_at`, `extra_time_seconds` (`int`, default `0`), `submitted_at`, `submission_reason` (`STUDENT`/`TIMEOUT`/`PROCTOR_FORCE`), `strike_count` (`int`, default `0`), `total_away_seconds` (`int`, default `0`), `last_heartbeat_at`, `auto_score` (`numeric(6,2)`), `manual_essay_score` (`numeric(6,2)`), `final_score_100` (`numeric(5,2)`), `essay_review_status` (`NOT_REQUIRED`/`PENDING`/`COMPLETED`) | `UNIQUE(exam_session_id, student_id)`. `device_token_hash` menegakkan *1-device binding* (`FR-010`). |
| **`exam_answers`** | Jawaban butir soal per siswa (idempoten untuk sinkronisasi offline). | `id` (PK), `tenant_id` (FK), `attempt_id` (FK → `exam_attempts`), `session_question_id` (FK → `exam_session_questions`), `client_seq` (`bigint`), `answer_payload` (`jsonb`), `is_flagged_unsure` (`boolean`), `is_correct` (`boolean`, nullable untuk esai), `score_awarded` (`numeric(5,2)`), `synced_at` | `UNIQUE(attempt_id, session_question_id)`. Upsert hanya memperbarui baris jika `incoming.client_seq > existing.client_seq` (`FR-011`). |
| **`exam_proctor_logs`** | Log *append-only* kejadian pengawasan & pelanggaran (`FR-012`, `FR-013`). | `id` (PK), `tenant_id` (FK), `exam_session_id` (FK), `attempt_id` (FK), `actor_type` (`STUDENT_CLIENT`/`PROCTOR`/`SYSTEM`), `actor_user_id` (nullable), `event_type` (`PAGE_EXIT`/`LOCKED`/`UNLOCKED`/`DEVICE_RESET`/`EXTRA_TIME`/`FORCE_SUBMIT`/`MARKED_ABSENT`/`LATE_CUTOFF`), `duration_seconds` (`int`, nullable), `note`, `created_at` | Sumber data langsung untuk kolom `Keluar Halaman` dan cetak **Berita Acara PTS/PAS**. |
| **`exam_item_analyses`** | Hasil perhitungan psikometri CTT & KKTP (`FR-014`). | `id` (PK), `tenant_id` (FK), `exam_session_id` (FK, UNIQUE), `sample_size_n` (`int`), `small_sample_warning` (`boolean`), `mean_score`, `highest_score`, `lowest_score`, `pass_rate_pct`, `reliability_coeff` (`numeric(5,4)`), `reliability_method` (`KR20`/`CRONBACH_ALPHA`), `items_metrics_json` (`jsonb`), `topic_mastery_json` (`jsonb`), `computed_at` | Dihitung 100% deterministik di backend dan dihitung ulang jika guru mengubah skor esai atau kunci jawaban. |

### 3.6 Kelompok F — Buku Nilai, Presensi & 3 Mode Game (`FR-015`, `FR-016`)

| Tabel | Tujuan | Kolom Kunci & Tipe Data | Batasan & Catatan |
| :--- | :--- | :--- | :--- |
| **`gradebook_columns`** | Kolom penilaian per Kelas × Mapel × Semester. | `id` (PK), `tenant_id` (FK), `classroom_id` (FK), `subject_id` (FK), `academic_year_id` (FK), `semester` (`1`/`2`), `category` (`HARIAN`/`TUGAS`/`SUMATIF`/`PAS`), `title`, `weight` (`numeric(5,2)`), `source_exam_session_id` (FK, nullable) | Mendukung tombol *"Ambil dari Ujian Online"* (`FR-015`). |
| **`gradebook_entries`** | Nilai siswa pada tiap kolom Buku Nilai. | `id` (PK), `tenant_id` (FK), `column_id` (FK → `gradebook_columns`), `student_id` (FK → `students`), `score` (`numeric(5,2)`), `notes` | `UNIQUE(column_id, student_id)`. Sumber data ekspor Excel format **e-Rapor**. |
| **`attendance_sessions`** | Sesi pertemuan presensi kelas. | `id` (PK), `tenant_id` (FK), `classroom_id` (FK), `subject_id` (FK, nullable), `teacher_id` (FK → `auth_users`), `session_date` (`date`), `topic_note` | Ringan dan terhubung ke kelas yang sama. |
| **`attendance_records`** | Status kehadiran siswa per pertemuan. | `id` (PK), `tenant_id` (FK), `attendance_session_id` (FK), `student_id` (FK), `status` (`HADIR`/`SAKIT`/`IZIN`/`ALPA`), `note` | `UNIQUE(attendance_session_id, student_id)`. |
| **`game_sessions`** | Sesi 3 mode permainan kelas (`FR-016`). | `id` (PK), `tenant_id` (FK), `host_user_id` (FK), `bank_id` (FK), `game_mode` (`QUIZ_LIVE`/`QUIZ_HOMEWORK`/`TUG_OF_WAR`/`COOP_CHALLENGE`), `room_code` (UNIQUE, 6 karakter), `realtime_channel` (`lokaajar:game:{id}`), `config_json` (`jsonb`), `status` (`LOBBY`/`RUNNING`/`FINISHED`), `homework_deadline_at` (nullable) | Menegakkan penamaan kanal ber-namespace `lokaajar:game:*`. |
| **`game_participants`** | Peserta siswa (tanpa akun) dalam 1 sesi game. | `id` (PK), `tenant_id` (FK), `game_session_id` (FK), `student_id` (FK, nullable), `display_name`, `team_side` (`A`/`B`/`COOP`, nullable), `total_score` (`int`), `correct_count` (`int`) | Mendukung partisipasi cepat via nama atau pencocokan siswa kelas. |
| **`game_responses`** | Catatan jawaban game untuk rekap *"Topik Paling Banyak Salah"*. | `id` (PK), `tenant_id` (FK), `game_session_id` (FK), `participant_id` (FK), `question_id` (FK), `is_correct` (`boolean`), `response_time_ms` (`int`), `answered_at` | Memungkinkan guru membahas soal tersulit setelah game selesai. |
| **`tenant_audit_logs`** | Jejak audit *append-only* aksi sensitif (`NFR-005`). | `id` (PK), `tenant_id` (FK), `actor_user_id` (nullable), `action` (`ROLE_UPDATED`/`DATA_EXPORTED`/`TENANT_DELETION_REQUESTED`/`SUBSCRIPTION_CHANGED`), `target_entity`, `target_id`, `metadata` (`jsonb`), `created_at` | Hanya boleh `INSERT`; dilarang `UPDATE`/`DELETE` oleh peran aplikasi normal. |

---

## 4. Isolasi Multi-Tenant & Kebijakan PostgreSQL RLS (`SEC-002`)

Seluruh tabel dengan kolom `tenant_id` wajib mengaktifkan **Row-Level Security (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`)** sebagai pertahanan berlapis di samping verifikasi aplikasi:

1. **Mekanisme Konteks Transaksi:** Pada setiap permintaan API yang sudah terautentikasi (baik via Better Auth untuk staf maupun Exam Session JWT untuk siswa), lapisan akses database membungkus operasi dalam transaksi yang menetapkan variabel sesi lokal PostgreSQL (`SET LOCAL app.current_tenant_id = '<tenant_uuid>'`).
2. **Kebijakan RLS Standar:**
   * `SELECT`, `INSERT`, `UPDATE`, `DELETE` pada tabel bertenant hanya diizinkan jika `tenant_id = current_setting('app.current_tenant_id', true)::uuid`.
   * Tabel *append-only* (`ai_quota_ledger`, `exam_proctor_logs`, `tenant_audit_logs`) hanya mengizinkan kebijakan `SELECT` dan `INSERT` (menolak `UPDATE` dan `DELETE` dari peran runtime aplikasi).
3. **Prinsip *Least Privilege*:**
   * Koneksi runtime aplikasi menggunakan peran PostgreSQL terbatas yang hanya memiliki hak akses pada skema `lokaajar` (bukan `superuser` dan tidak memiliki `BYPASSRLS`).
   * Koneksi migrasi menggunakan peran terpisah khusus saat eksekusi migrasi CI/CD (`OPS-003`).

---

## 5. Strategi Indexing & Optimasi Kinerja (`NFR-002`)

Seluruh indeks komposit pada tabel bertenant mendahulukan `tenant_id` agar pemindaian indeks selaras dengan predikat RLS:

| Tabel | Indeks Komposit Kunci | Tujuan Kinerja |
| :--- | :--- | :--- |
| `exam_attempts` | `(tenant_id, exam_session_id, status)` & `(exam_session_id, last_heartbeat_at)` | Mempercepat layar pantau pengawas 10 detik (`SCR-08`) untuk ratusan siswa serentak. |
| `exam_answers` | `UNIQUE(attempt_id, session_question_id)` | Menjamin *batch upsert* offline idempoten berjalan dalam waktu O(log N) tanpa pemindaian tabel penuh. |
| `exam_sessions` | `UNIQUE(session_code)` & `(tenant_id, status, scheduled_start_at)` | Pencarian cepat saat siswa memindai QR/kode masuk dan daftar ujian aktif di Beranda. |
| `questions` | `(tenant_id, bank_id, question_type)` & `(tenant_id, topic_tag)` | Filter cepat Bank Soal dan agregasi penguasaan topik KKTP. |
| `curriculum_documents` | `(tenant_id, visibility, doc_type, updated_at DESC)` | Mempercepat tampilan `Dokumen Saya` dan `Pustaka Bersama`. |
| `students` | `(tenant_id, classroom_id, is_active)` | Pencocokan daftar nama siswa cepat saat gerbang ujian (`SCR-12`) & Buku Nilai. |
| `ai_quota_ledger` | `(tenant_id, created_at DESC)` | Audit riwayat pemakaian kuota AI per bulan. |

---

## 6. Tata Kelola Migrasi, Seeding, Backup & Retensi Data (`OPS-003`, `OPS-004`)

### 6.1 Aturan Migrasi Aman (*Expand-and-Contract*)
* Seluruh perubahan skema wajib melalui berkas migrasi Drizzle berversi yang tersimpan di Git; perubahan manual langsung di dashboard SQL produksi dilarang.
* Perubahan destruktif (ganti nama kolom, hapus kolom, ubah tipe data) wajib memakai pola **Expand-and-Contract** dalam dua rilis terpisah agar rilis berjalan *zero-downtime* dan aman untuk *rollback*.
* Setiap skrip migrasi wajib diverifikasi tidak mengandung referensi ke skema `public` atau `auth`.

### 6.2 Pemisahan *System Seed* vs. *Dummy Fixture* (`OPS-004`)
* **`System Seed` (Aman & Wajib di Produksi, Idempoten):** Hanya mengisi `subscription_plans` (4 tier paket) dan `curriculum_cp_references` (data resmi CP & 8 Dimensi Profil Lulusan Permendikdasmen 13/2025).
* **`Demo / Test Fixture` (Dilarang di Produksi):** Data sekolah contoh, akun guru uji, soal contoh, dan simulasi ujian hanya boleh dijalankan pada lingkungan `development` atau `test` dengan pemeriksaan penjaga lingkungan (`NODE_ENV !== 'production'`).

### 6.3 Backup, PITR & Penghapusan Data UU PDP / PP 33/2026 (`NFR-005`)
* **Backup & Pemulihan:** Mengandalkan backup harian otomatis Supabase + ekspor logis berkala khusus skema `lokaajar` (`pg_dump --schema=lokaajar`) agar pemulihan LokaAjar dapat dilakukan secara independen tanpa memengaruhi proyek lain di instance Supabase yang sama.
* **Hak Hapus Data Tenant (*Right to Erasure*):** Ketika `SCHOOL_ADMIN` mengajukan penghapusan akun sekolah, status tenant berpindah ke `DELETION_PENDING` (jendela pembatalan 7 hari), lalu pekerjaan penghapusan membersihkan seluruh baris milik `tenant_id` tersebut di skema `lokaajar` (melalui relasi *cascade* terkontrol) sekaligus menghapus seluruh objek di prefix `tenants/{tenant_id}/` pada bucket `lokaajar-files`.