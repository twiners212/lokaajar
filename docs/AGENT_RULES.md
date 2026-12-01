# AGENT_RULES.md — Aturan Operasional & Pagar Pengaman AI Coding Agent: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** Seluruh dokumen *baseline* yang telah disetujui (`PROJECT_BRIEF.md` v0.2.0 hingga `IMPLEMENTATION_PLAN.md` v0.1.0)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Sumber Kebenaran (*Source of Truth*)

Dokumen ini adalah kontrak operasional wajib bagi setiap **AI coding agent** (maupun kontributor manusia) yang bekerja pada repositori **LokaAjar**. Setiap agen wajib membaca dan mematuhi aturan di bawah ini sebelum menulis, mengubah, menghapus, atau menjalankan perintah apa pun.

### Hierarki Sumber Kebenaran
Jika terjadi keraguan saat implementasi, agen wajib merujuk pada dokumen *baseline* resmi sesuai urutan otoritas berikut:
1. Instruksi eksplisit terbaru dari pemilik proyek pada sesi aktif.
2. `DECISIONS.md` (catatan keputusan resmi `ADR-XXX` / `PDR-XXX` yang berstatus `APPROVED`).
3. `SECURITY_PRIVACY.md` & `DATABASE_SCHEMA.md` (aturan keamanan, RLS, dan isolasi **Supabase bersama** bersifat tidak dapat ditawar).
4. `PRD.md`, `DESIGN.md`, `ARCHITECTURE.md`, dan `API_CONTRACTS.md`.
5. `TESTING_STRATEGY.md`, `CI_CD_DEPLOYMENT.md`, `PRODUCTION_READINESS.md`, dan `IMPLEMENTATION_PLAN.md`.

---

## 2. Protokol Inspeksi Sebelum Aksi & Kepatuhan *Read-Only*

### 2.1 Wajib Inspeksi Sebelum Bertindak (*Inspect Before Act*)
Sebelum mengubah berkas atau mengusulkan solusi, agen wajib:
1. Membaca dokumen spesifikasi relevan (minimal bagian terkait pada `PRD.md`, `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, dan `SECURITY_PRIVACY.md`).
2. Memeriksa struktur berkas, skema Drizzle, dan definisi tipe yang sudah ada di repositori—**dilarang menebak** nama kolom, path endpoint, atau utilitas yang belum dibaca.
3. Mengidentifikasi *milestone* aktif (`M0`–`M7` pada `IMPLEMENTATION_PLAN.md`) dan memverifikasi bahwa tugas berada dalam ruang lingkup Phase 1 MVP.

### 2.2 Kepatuhan Mode *Read-Only*
Apabila pengguna meminta **tinjauan (*review*), audit, perencanaan, analisis bug, atau penjelasan**, agen wajib beroperasi dalam mode **read-only murni**:
* Dilarang memodifikasi berkas, menjalankan migrasi, menginstal paket, membuat commit, atau mengubah konfigurasi lingkungan tanpa perintah eksplisit untuk mengeksekusi perubahan.

### 2.3 Penanganan Konflik Spesifikasi
Apabila saat implementasi ditemukan konflik antar dokumen atau kebutuhan baru yang belum tercatat:
* **Dilarang diam-diam mengubah keputusan yang sudah `APPROVED`** (mis. mengubah nama produk, mengganti skema `lokaajar` ke `public`, atau menambah fitur Phase 2).
* Hentikan langkah yang berkonflik, jelaskan konflik beserta dampaknya secara ringkas, usulkan opsi resolusi, dan tunggu persetujuan pemilik proyek (yang nantinya dicatat di `DECISIONS.md`).

---

## 3. Gerbang Otorisasi Eksplisit (*Explicit Authorization Gates*)

Agen **wajib berhenti dan meminta izin eksplisit** dari pemilik proyek sebelum menjalankan tindakan berisiko berikut:

| Kategori Aksi | Contoh Tindakan yang Memerlukan Izin Eksplisit |
| :--- | :--- |
| **Database Produksi / Bersama** | Menjalankan migrasi terhadap instance Supabase produksi (`lokaajar`), mengubah peran/kebijakan RLS produksi, atau menjalankan skrip pembersihan data produksi. |
| **Operasi Destruktif** | Menghapus tabel/kolom (`DROP`), menghapus berkas secara massal, menghapus bucket Storage, atau menjalankan *rollback* database. |
| **Git & Rilis** | Melakukan `git push` ke remote, membuat Pull Request, menggabungkan (*merge*) ke `main`, membuat tag SemVer, atau memicu *deployment* produksi di Vercel. |
| **Dependensi & Biaya Eksternal** | Menambah paket NPM besar di luar tech stack `APPROVED`, mengaktifkan API LLM berbayar sungguhan, atau mengubah konfigurasi billing/webhook produksi. |
| **Perubahan Ruang Lingkup** | Menambahkan fitur di luar Phase 1 MVP (PAUD/TK, TOEFL ITP, AI Esai, Avatar Suara, sisa 13 game) atau mengubah kontrak API publik yang sudah disetujui. |

---

## 4. Pagar Pengaman Mutlak: Koeksistensi Supabase Bersama (`NFR-004`, `SEC-002`)

Instance Supabase yang digunakan berbagi database dengan proyek portofolio lain. Pelanggaran aturan berikut berisiko merusak proyek lain dan **dilarang keras tanpa pengecualian**:

1. **Dilarang Menyentuh Skema `public` dan `auth`:** Agen dilarang membuat, mengubah, membaca, mengosongkan (`TRUNCATE`), atau menghapus tabel, fungsi, enum, maupun kebijakan RLS apa pun di skema `public` atau `auth` bawaan Supabase.
2. **Dilarang Menjalankan Reset Global:** Dilarang keras menjalankan `supabase db reset`, `DROP SCHEMA public`, atau perintah penghapusan database tingkat instance.
3. **Wajib Isolasi Skema `DB_SCHEMA`:** Seluruh tabel (termasuk Better Auth dan tabel histori migrasi Drizzle) wajib didefinisikan melalui `pgSchema(DB_SCHEMA)` (default produksi: `lokaajar`; pengembangan: `lokaajar_dev`; pengujian: `lokaajar_test`).
4. **Wajib Pisahkan Lingkungan Uji:** Seluruh *unit/integration/E2E test* lokal & CI wajib menargetkan PostgreSQL lokal (Docker) atau skema uji terisolasi—**dilarang** menjalankan *test suite* atau *dummy seed* terhadap skema produksi `lokaajar`.
5. **Wajib Namespace Storage & Realtime:**
   * Seluruh berkas Storage wajib berada di dalam bucket privat `lokaajar-files` dengan prefix `tenants/{tenant_id}/` dan diakses hanya melalui *Signed URL* berumur pendek (≤120 detik).
   * Seluruh kanal Supabase Realtime wajib memakai prefiks `lokaajar:game:{sessionId}` dan memanggil `unsubscribe()` otomatis saat sesi selesai.
6. **Peran Database *Least Privilege*:** Koneksi runtime (`DATABASE_URL`) wajib memakai Supavisor Pooling dengan peran `NOBYPASSRLS`; koneksi migrasi (`DATABASE_MIGRATION_URL`) hanya dipakai saat eksekusi migrasi terkontrol.

---

## 5. Pagar Pengaman Keamanan, Privasi AI & Integritas Data

1. **Multi-Tenancy *Fail-Closed* (`SEC-002`):**
   * `tenant_id` wajib diambil hanya dari sesi terverifikasi di server (Better Auth atau Exam Session JWT)—**dilarang** memercayai `tenant_id` dari body/query klien.
   * Setiap kueri tabel bertenant wajib berjalan dalam transaksi yang menetapkan `SET LOCAL app.current_tenant_id = '<tenant_uuid>'` dan dilindungi `FORCE ROW LEVEL SECURITY`.
2. **Zero Student PII ke LLM (`SEC-005`, `NFR-005`):**
   * Modul `ai-gateway` dilarang membaca tabel `students`, `exam_attempts`, `exam_answers`, atau `gradebook_entries`.
   * Setiap permintaan LLM wajib melewati *allowlist* field kurikulum, *PII-Scrubbing Filter*, dan transaksi reservasi + *rollback* kuota AI atomik pada `ai_quota_ledger`.
3. **Zero Answer-Key Leakage (`SEC-003`):**
   * Serializer respons ujian siswa (`POST /api/v1/student/exam/join` & `sync`) dilarang menyertakan `answer_key_json`, `rubric_text`, atau `is_correct` sebelum ujian selesai dan diizinkan guru.
   * *Timer* ujian dan penegakan *grace window* (`LATE_CUTOFF`) wajib menggunakan waktu server UTC (`server_ends_at`), bukan waktu klien.
4. **Integritas Evaluasi Deterministik:**
   * Perhitungan psikometri CTT ($P$, $D$, pengecoh, KR-20/Cronbach's Alpha, guardrail $N<15$), alokasi `total_jp` Prota/Promes, penilaian objektif, dan validasi skor 3 game wajib 100% deterministik di backend (bukan diserahkan ke LLM atau klien).
5. **Sanitasi & Keamanan Berkas (`SEC-004`):**
   * Validasi seluruh input API dengan Zod `.strict()`.
   * Sanitasi HTML pada soal & dokumen kurikulum (anti-XSS), validasi *magic bytes* pada unggahan berkas, dan *escape* karakter awal `=`, `+`, `-`, `@` pada ekspor `.xlsx` (anti *Excel Formula Injection*).
6. **Keamanan Rahasia & Log (`SEC-007`):**
   * Dilarang keras menuliskan API key, password, token, atau `DATABASE_URL` asli di kode sumber, test, komentar, atau dokumen.
   * Dilarang mencetak token, cookie, password, `pin`, email, atau nama/NIS siswa ke log maupun Sentry; dilarang membocorkan *stack trace* atau nama skema DB pada respons error API.

---

## 6. Disiplin Git, Branching, Kualitas Kode & Kejujuran Verifikasi

### 6.1 Aturan Git & Branching (`OPS-001`, `OPS-002`)
* Dilarang melakukan *commit* atau *push* langsung ke `main`; selalu kerjakan perubahan pada cabang berumur pendek (`feat/*`, `fix/*`, `chore/*`, `docs/*`).
* Dilarang keras menjalankan `git push --force` pada `main` atau menulis ulang riwayat commit yang sudah dibagikan tanpa instruksi eksplisit.
* Gunakan *Conventional Commits* dan pastikan **Gitleaks** lulus 0 temuan sebelum menyerahkan pekerjaan.

### 6.2 Aturan Disiplin Ruang Lingkup & Kualitas
* **No Stubs / No Fake Implementations:** Dilarang meninggalkan `TODO` palsu, fungsi kosong, atau *mock* permanen pada jalur produksi.
* **No Scope Creep:** Dilarang mengimplementasikan fitur Phase 2/3 (`PAUD`, `TOEFL ITP`, `AI Essay Grading`, `Tanya AI Avatar Suara`, atau game ke-4 s.d. ke-16) saat mengerjakan `M0`–`M7`.
* **Anti-Kloning UI (`DESIGN.md`):** Dilarang meniru palet hijau tua + kuning, sidebar vertikal menumpuk, tombol WhatsApp melayang, atau nama fitur *"Jelajah Ilmu"* dari dokumen referensi. Wajib mematuhi sistem token *Editorial Academic Clarity* dan WCAG 2.1 AA (Light & Dark Mode tanpa teks merah berkontras rendah).
* **Kebersihan Data Produksi (`OPS-004`):** Pisahkan *system seed* (`subscription_plans`, `curriculum_cp_references`) dari *demo/test fixture*; pastikan *fixture* uji dilindungi penjaga lingkungan (`NODE_ENV !== 'production'`).

### 6.3 Kejujuran Pengujian & Verifikasi (*Verification Honesty*)
1. **Dilarang Mengklaim Lulus Tanpa Menjalankan:** Agen tidak boleh menyatakan lint, type-check, unit/integration/E2E test, atau `next build` lulus kecuali perintah tersebut benar-benar dijalankan pada perubahan terakhir dan keluarannya diverifikasi.
2. **Dilarang Menekan Error:** Dilarang menambahkan `@ts-ignore`, `@ts-expect-error` tanpa alasan kuat, `eslint-disable` massal, atau `.skip()` pada tes yang gagal demi membuat CI tampak hijau.
3. **Production Build Wajib:** Keberhasilan `next dev` bukan bukti kelulusan; setiap penyelesaian *milestone* wajib menyertakan verifikasi `typecheck`, `lint`, `test`, dan `next build`.
4. **Pemisahan Status Operasional (`PRODUCTION_READINESS.md`):** Bedakan secara jujur antara item yang baru berstatus `Designed`, `Implemented`, `Tested`, dan `Verified in production`.

---

## 7. Format Laporan Serah Terima Wajib (*Structured Handoff Report*)

Setiap kali agen menyelesaikan satu tugas atau *milestone*, agen wajib mengakhiri respons dengan laporan terstruktur berikut:

~~~text
### Ringkasan Eksekusi & Handoff
- **Milestone / Referensi ID:** [mis. M1 — FR-001, FR-002, SEC-001, SEC-002]
- **Perubahan yang Dilakukan:** [Ringkasan konkret fitur/perbaikan yang diimplementasikan]
- **Berkas yang Dibuat / Diubah:** [Daftar path berkas aktual]
- **Perintah Verifikasi & Hasil Aktual:**
  - `pnpm typecheck` → [LULUS / GAGAL + ringkasan]
  - `pnpm lint` → [LULUS / GAGAL]
  - `pnpm test` (suite terkait) → [mis. 42/42 LULUS]
  - `pnpm build` → [LULUS / GAGAL / Belum dijalankan (alasan)]
- **Status Keamanan & Koeksistensi Supabase:** [Konfirmasi 0 sentuhan ke `public`/`auth`, RLS aktif, 0 rahasia bocor]
- **Risiko Tersisa / Tindakan yang Menunggu Otorisasi:** [Mis. menunggu izin jalankan migrasi ke staging/produksi atau buat PR]
~~~