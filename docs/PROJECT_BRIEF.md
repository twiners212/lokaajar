# PROJECT_BRIEF.md — LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.2.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED` — target domain `lokaajar.id`)  
**Product Category:** B2B Multi-Tenant EdTech SaaS (Indonesian K-12 Schools & Tutoring Centers / *Bimbel*)  
**Project Context:** Proyek portofolio pribadi berstandar *production-ready* (`APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

> **Evidence Tagging Legend:**  
> `Verified Reference` = Didukung langsung oleh dokumen referensi terlampir (`research_1.md`, `mejapintar_reference.md`, `mejapintar-homepage-full-2026-11-25.pdf`).  
> `External Research` = Temuan pasar, regulasi, atau kompetitor pihak ketiga yang tercatat di `research_1.md` (*point-in-time* per November 2026; perlu verifikasi ulang sebelum rilis komersial).  
> `Analysis` = Sintesis independen atas bukti yang ada.  
> `Recommendation` = Usulan keputusan produk, UX, atau arsitektur.  
> `Assumption` = Hipotesis yang belum divalidasi langsung ke pengguna akhir.  
> `Approved Decision` = Keputusan yang telah dikonfirmasi secara eksplisit oleh pemilik proyek.

---

## 1. Executive Vision & Problem Statement

### 1.1 Vision (`Approved Decision`)
Menjadi ruang kerja digital terpadu paling andal bagi sekolah dan *bimbel* di Indonesia untuk menyelenggarakan **ujian berbasis ponsel tanpa aplikasi yang tahan gangguan sinyal**, menghasilkan **analisis butir soal & daftar remedial KKTP secara otomatis**, menyusun **administrasi pembelajaran sesuai Permendikdasmen No. 13 Tahun 2025 yang terhubung ke ekspor e-Rapor**, serta menjalankan **permainan kelas interaktif** dari satu bank soal yang sama.

### 1.2 Core Problems Solved
1. **Kegagalan Ekosistem CBT Ponsel di Sekolah (`External Research`, `Verified Reference`):**  
   Banyak sekolah masih bergantung pada Candy CBT lawas (PHP 7.4 EOL) dan aplikasi Android Exambro gratis yang dikeluhkan karena iklan mengganggu di tengah ujian (memicu kunci curang) serta jawaban hilang saat sinyal putus. Sementara itu, Google Forms Locked Mode hanya berjalan di Chromebook terkelola, dan Focus Mode Wayground/Quizizz terkunci di paket sekolah berbayar.
2. **Analisis Butir Soal & Remedial KKTP Masih Manual (`External Research`, `Verified Reference`):**  
   Perhitungan tingkat kesukaran, daya beda, pengecoh, dan daftar remedial/pengayaan KKTP masih sering dikerjakan manual di Excel atau alat lawas (AnBuso/ANATES), menyebabkan banyak guru melewatkan evaluasi kualitas soal.
3. **Beban Administrasi Kurikulum Berulang & Risiko Entri Ganda (`External Research`, `Verified Reference`):**  
   Guru menyusun ulang Prota, Promes, ATP, Modul Ajar/RPM, dan LKPD tiap semester dengan penyesuaian **Permendikdasmen No. 13 Tahun 2025** (*Pembelajaran Mendalam* & *8 Dimensi Profil Lulusan*). Platform sekolah yang tidak menyediakan ekspor nilai siap impor ke **e-Rapor** rentan ditinggalkan pada bulan ke-3 (*Month-3 Reversion*).
4. **Alat Kuis/Game Global Terbatas & Mahal dalam USD (`External Research`):**  
   Platform global (Wordwall, Kahoot!, Wayground) memperketat batas akun gratis (mis. 3 aktivitas di Wordwall, 20 aktivitas di Wayground) dan menagih biaya per guru dalam USD.

---

## 2. Independent Brand Identity & Positioning

### 2.1 Brand Name (`Approved Decision`)
* **Nama Produk:** **LokaAjar**
* **Rasional:** Gabungan kata *Loka* (ruang/ekosistem) dan *Ajar* (pembelajaran). Formal untuk konteks B2B sekolah/yayasan, singkat (4 suku kata), independen dari referensi maupun kompetitor (*Mejapintar, Ruang GTK, Pijar Sekolah, Jelajah Ilmu, Kelas Pintar, RencanaGuru*), serta fleksibel untuk ekspansi jangka panjang.
* **Skrining Awal Benturan (`Analysis`):** Penelusuran awal tidak menemukan produk SaaS/EdTech aktif bernama *LokaAjar* atau domain aktif `lokaajar.id`. *(Bukan pemeriksaan hukum merek resmi; verifikasi DJKI tetap diperlukan jika suatu saat dikomersialisasi).*
* **Mitigasi Merek Fitur (`Approved Decision`):** Tidak menggunakan nama *"Jelajah Ilmu"* untuk fitur/game apa pun guna menghindari benturan langsung dengan LMS K-12 milik Acer Indonesia (`jelajahilmu.com`).

### 2.2 Market Positioning (`Approved Decision`)
* **Positioning Statement:** *"Sistem Ujian Anti-Curang Tanpa Aplikasi, Analisis Soal Otomatis, dan Administrasi Permendikdasmen 13/2025 dalam Satu Langganan Sekolah."*
* **Core Differentiators:**
  1. **Zero-Install, Ad-Free Mobile CBT + Offline Auto-Save:** Akses siswa via QR/kode + PIN tanpa akun permanen dan tanpa instalasi APK, dilengkapi antrean penyimpanan lokal (`IndexedDB`) dan sinkronisasi otomatis.
  2. **One-Click Psychometric Item Analysis (CTT) & KKTP Remedial PDF:** Perhitungan statistik butir soal deterministik (0 biaya AI) dengan keluaran PDF berkop sekolah dan Excel.
  3. **Connected Permendikdasmen 13/2025 Pipeline + e-Rapor Export:** Dokumen `Prota → Promes → ATP → RPM/Modul Ajar → LKPD → Bank Soal → Buku Nilai` saling terhubung dan siap diekspor ke format Excel e-Rapor.
  4. **Flat-Rate IDR School Pricing:** Harga per sekolah berbasis IDR (bukan per siswa dan bukan per guru dalam USD), dengan paket awal di bawah ambang Rp1.000.000/tahun (relaksasi Pasal 12 Permendikdasmen No. 15/2026).
  5. **Privacy-by-Design (UU PDP & PP No. 33 Tahun 2026 Ready):** Tanpa akun siswa permanen, *PII scrubbing* sebelum panggilan LLM (nol identitas siswa dikirim ke penyedia AI), isolasi tenant ketat, serta rancangan *School DPA* dan penghapusan data tenant.

---

## 3. Target Users & Go-To-Market Beachhead

### 3.1 Target Segment & Beachhead (`Approved Decision`)
* **Segmen Utama (Phase 1):** Sekolah swasta/yayasan (SD/SMP/SMA/SMK) dan lembaga *bimbel* lokal (keputusan cepat tanpa hambatan wajib PKP/SIPLah).
* **Ekspansi Lanjutan (Phase 2):** Sekolah negeri via **SIPLah / Dana BOS** serta lembaga **PAUD/TK** (modul non-AI khusus).

### 3.2 User Roles (MVP)
| Peran | Deskripsi & Kebutuhan Utama | Model Autentikasi |
| :--- | :--- | :--- |
| **Admin Sekolah / Wakasek Kurikulum** | Mengelola akun guru, kelas, mapel, impor data siswa via Excel, pengaturan kop sekolah, jadwal ruang PTS/PAS, langganan, dan melihat arsip/analisis sekolah. | Akun permanen (1 email mendukung multi-peran Admin + Guru + Pengawas). |
| **Guru** | Menyusun Prota/Promes/ATP/RPM/LKPD, mengelola bank soal (AI/manual/impor), menjalankan ujian & game kelas, meninjau hasil & analisis soal, mengisi presensi/buku nilai, ekspor e-Rapor. | Akun permanen (beralih peran di dalam aplikasi tanpa email kedua). |
| **Pengawas Ujian (PTS/PAS)** | Memantau sesi ujian per ruang, membacakan token sesi, melihat status pengerjaan/pelanggaran/sinyal siswa, membuka kunci siswa (*unlock*), dan mencetak *Berita Acara*. | Peran kontekstual pada akun guru/staf yang ditugaskan per sesi ruang. |
| **Siswa** | Mengikuti ujian online dan permainan kelas melalui browser ponsel sendiri, melihat status penyimpanan lokal/sinyal, serta mengerjakan mode PR (*Main Bersama*). | **Tanpa akun permanen.** Masuk via QR/Kode Sesi + PIN + pencocokan daftar siswa (*Scoped Short-Lived Exam Session JWT*). |

---

## 4. Product Scope: MVP vs. Deferred Features (`Approved Decision`)

### 4.1 In-Scope MVP (Phase 1 — 4 Integrated Pillars)
1. **Pilar 1 — Inti Tenant, Identitas & Kurikulum (`P0`):**
   * Workspace multi-tenant terisolasi per sekolah/bimbel (`tenant_id` + PostgreSQL RLS).
   * Autentikasi **1 email multi-peran** (menghapus *workaround* `+guru`).
   * Impor massal kelas, mapel, dan daftar siswa via template Excel.
   * Basis data referensi resmi **Capaian Pembelajaran (CP)** & **8 Dimensi Profil Lulusan (Permendikdasmen No. 13/2025)**.
2. **Pilar 2 — Administrasi Guru Berbantuan AI (*Draft-First*) (`P0`):**
   * Penyusunan terpandu berbasis konteks sekolah (minggu efektif, JP/pekan, fasilitas lokal) untuk **Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD** yang saling terhubung.
   * Penanda wajib *"Draft AI — perlu ditinjau guru"* dengan editor penuh sebelum simpan/ekspor.
   * *Pustaka Bersama* internal sekolah serta ekspor **DOCX** dan **PDF berkop sekolah**.
3. **Pilar 3 — CBT Ponsel Anti-Curang, PTS/PAS & Analisis Otomatis (`P0`–`P1`):**
   * Bank Soal 4 tipe (Pilihan Ganda, Isian Singkat, Menjodohkan, Esai) + impor Word/Excel (0 kuota AI) + generator soal AI.
   * Runner ujian mobile-web: penyimpanan offline `IndexedDB`, sinkronisasi otomatis tahan sinyal putus (jendela tenggang terkontrol 30–60 detik pasca-tenggat), *server-authoritative timer*, pengacakan soal/opsi, *1-device session binding*.
   * Mode ketat 3-pelanggaran (*3-strike lock*) berbasis `visibilitychange`/fullscreen/anti-copy-paste dengan log durasi keluar halaman dan tombol *Buka Kunci* oleh guru/pengawas.
   * Layar pantau ujian langsung (*heartbeat* periodik 10–15 detik) + orkestrasi ruang/token PTS/PAS + cetak daftar hadir & *Berita Acara*.
   * **Analisis Butir Soal (CTT)** otomatis (tingkat kesukaran, daya beda, pengecoh, reliabilitas KR-20/Cronbach's Alpha, rekomendasi pakai lagi/perbaiki/ganti) + **Daftar Remedial & Pengayaan KKTP** (PDF berkop + Excel).
   * **Buku Nilai + Presensi ringan** dengan fitur *"Ambil dari Ujian Online"* dan **Ekspor Excel kompatibel format e-Rapor**.
4. **Pilar 4 — 3 Mode Permainan Kelas (`P1`):**
   * Menggunakan bank soal yang sama, rendah latensi, dan mendukung kelas tanpa proyektor:
     1. **Kuis Serentak** (mode live proyektor + mode PR/tanpa proyektor).
     2. **Tarik Tambang Tim** (tarikan dirata-rata per anggota tim; mendukung mode layar terbagi).
     3. **Tantangan Kelas** (kooperatif melawan target/monster bersama).

### 4.2 Explicitly Deferred (Out of MVP Scope)
* **Phase 2 (`P2`):** Mode khusus PAUD/TK (non-AI + tautan refleksi orang tua), Simulasi TOEFL ITP (audio pra-generasi), Saran Penilaian Esai AI (tunggal & pemeriksa kedua), integrasi SIPLah/PKP penuh, dan opsi *Android companion kiosk wrapper*.
* **Phase 3 / Reconsider (`P3` / Cut):** Hub Video Pembelajaran, Jurnal 7 KAIH, TTS "Bacakan" & font disleksia (opsional ringan), sisa 13 game arcade/fisika, serta **Tanya AI di Kelas (Avatar Suara)**.

---

## 5. Independent UI/UX Direction (`Approved Decision`)
* **Gaya Visual — *Editorial Academic Clarity*:** Bersih, berorientasi efisiensi tugas, kontras tinggi (WCAG 2.1 AA), mendukung **Light Mode** (utama untuk cetak/proyektor) dan **Dark Mode** (tanpa teks merah berkontras rendah). Tidak meniru palet hijau tua + kuning, sidebar menumpuk, atau tombol WhatsApp melayang milik referensi.
* **Navigasi 4 Pilar:** *Top Workspace Switcher* (`Kurikulum & Dokumen`, `Bank Soal & Ujian`, `Analisis & Nilai`, `Permainan Kelas`) + *Command Palette* (`Ctrl+K`) serta mode layar penuh untuk pengawasan ujian.
* **UX Ponsel Siswa:** Ultra-ringan untuk jaringan 3G/4G, indikator jelas status penyimpanan (`Tersimpan lokal` vs `Tersinkron`), daftar periksa pra-ujian (*Mode Jangan Ganggu*), dan target sentuh besar.

---

## 6. Commercial Model & Quota Baseline (`Approved Decision` — sebagai baseline PRD)
*Struktur paket berikut digunakan sebagai aturan bisnis pada `PRD.md` (untuk kebutuhan demo portofolio, alur pembayaran mendukung mode sandbox/simulasi VA & QRIS + cetak PDF Invoice/Kwitansi SPJ):*

| Paket | Harga Baseline | Guru | Kuota AI / Bln | Kapasitas Ujian | Catatan Kunci |
| :--- | :--- | :-: | :-: | :--- | :--- |
| **Uji Coba Gratis** | Rp0 / 30 hari | Maks. 10 | 100 unit | Kuis harian tanpa batas; maks. 60 serentak | Tanpa kartu kredit, tanpa tagihan otomatis. |
| **Paket Hemat** | Rp99.000/bln atau Rp990.000/thn | ≤10 | 500 unit | Kuis harian tanpa batas; maks. 60 serentak | Tahunan <Rp1.000.000 (Pasal 12 BOS); termasuk Game PR. |
| **Paket Standar** | Rp199.000/bln atau Rp1.990.000/thn | ≤25 | 1.500 unit | Kuis harian tanpa batas; maks. 200 serentak | Mencakup orkestrasi PTS/PAS satu sekolah & *Pustaka Bersama*. |
| **Paket Sekolah Besar** | Rp349.000/bln atau Rp3.490.000/thn | ≤50 | 3.500 unit | Kuis harian tanpa batas; maks. 500 serentak | Dukungan prioritas & paket dokumen SPJ/penawaran yayasan. |

*Top-up kuota AI tambahan: **+100 unit AI** dengan harga baseline **Rp25.000** (dapat dikonfigurasi tanpa mengubah kode aplikasi).*

---

## 7. Tech Stack & Shared Supabase Coexistence Strategy (`APPROVED`)

Arsitektur berikut dirancang khusus agar **LokaAjar** berjalan optimal sebagai aplikasi portofolio berstandar produksi di atas **instance Supabase yang sudah aktif dan berbagi database dengan proyek lain**:

| Lapisan | Teknologi (`APPROVED`) | Rasional & Strategi Koeksistensi |
| :--- | :--- | :--- |
| **Frontend & Backend Web** | **Next.js (App Router) + TypeScript + Tailwind CSS v4 + shadcn/ui + TanStack Query v5 + React Hook Form + Zod** (hosting: Vercel) | Satu basis kode full-stack; Next.js Route Handlers & Server Actions bertindak sebagai lapisan backend/API terverifikasi untuk seluruh logika bisnis, validasi Zod, perhitungan CTT, dan panggilan AI. |
| **Database & Coexistence Strategy** | **Supabase PostgreSQL (Existing Instance) + Supavisor Connection Pooling + Drizzle ORM** | **Isolasi Skema Fleksibel:** Seluruh tabel `LokaAjar` ditempatkan dalam **PostgreSQL Custom Schema terdedikasi** yang dapat dikonfigurasi lewat env (`DB_SCHEMA=lokaajar`) menggunakan Drizzle `pgSchema`, lengkap dengan tabel pelacak migrasi terisolasi di dalam skema tersebut. Tidak menyentuh skema `public` atau tabel milik proyek lain. *(Opsi cadangan terdokumentasi: prefix tabel `lokaajar_*` jika suatu saat harus berjalan pada skema `public`)*. |
| **Isolasi Multi-Tenant (Dalam LokaAjar)** | **PostgreSQL Row-Level Security (RLS)** + kolom `tenant_id` wajib + verifikasi `tenant_id` di lapisan backend | Menjamin isolasi data ketat antar sekolah/bimbel di dalam skema `lokaajar` sekaligus menjaga keamanan dari proyek lain di instance Supabase yang sama. |
| **Autentikasi & RBAC** | **Better Auth** (tabel auth disimpan di skema `lokaajar`) + **Scoped Short-Lived Exam Session JWT (`HttpOnly` Cookie)** untuk Siswa | **Menghindari benturan `auth.users` Supabase:** Karena instance Supabase dipakai bersama proyek lain, menyimpan tabel auth Better Auth di skema `lokaajar` mencegah tabrakan akun/email dengan proyek lain sekaligus mendukung 1 email multi-peran (*role switcher*) secara native. Siswa tetap bebas akun permanen. |
| **Sinkronisasi Ujian Offline** | **IndexedDB (Dexie.js)** di klien + **HTTP Heartbeat & Batch Upsert (10–15 dtk ber-jitter)** ke Next.js API Route Handlers | Ujian tidak membebani kuota koneksi WebSocket Supabase Realtime; jauh lebih tahan *thundering herd* pada Wi-Fi sekolah dan bekerja dalam batas koneksi Supavisor. |
| **Real-Time 3 Game Kelas** | **Supabase Realtime (Broadcast & Presence Channels)** dengan *channel namespace* ketat (`lokaajar:game:{sessionId}`) | Memanfaatkan fitur bawaan Supabase yang sudah aktif tanpa perlu menambah layanan eksternal (Cloudflare DO / Redis). Penggunaan *namespace* `lokaajar:` mencegah tabrakan kanal dengan proyek lain. *Trade-off:* Dibatasi kuota koneksi serentak paket Supabase (200 di Free / 500+ di Pro), sangat memadai untuk 1–3 ruang kelas (~30–40 siswa/ruang) pada skenario MVP/portofolio. |
| **Penyimpanan Berkas** | **Supabase Storage** (bucket khusus `lokaajar-files` atau prefiks terisolasi, *private signed URLs*) | Menyimpan kop sekolah, berkas ekspor PDF/DOCX, dan lampiran soal secara terpisah dari bucket proyek lain. |
| **AI Layer (Provider-Agnostic)** | **Vercel AI SDK** di belakang *Internal PII-Scrubbing Adapter* (model hemat default: Gemini Flash-Lite / Claude Haiku, dikonfigurasi via env) | Memisahkan logika bisnis dari penyedia LLM tertentu dan memastikan nol identitas siswa/PII keluar ke API AI pihak ketiga. |
| **Ekspor Dokumen** | **`docx`** (Word), **ExcelJS / SheetJS** (impor bank soal & ekspor format e-Rapor), **`@react-pdf/renderer` / `pdfmake`** (PDF murni JS/Node berkop sekolah, ringan untuk serverless) | Menghasilkan dokumen siap edit di MS Word dan rekap nilai siap impor e-Rapor. |
| **Pembayaran (Portofolio & Siap Produksi)** | **Adapter Pembayaran Modular** (mendukung Sandbox Xendit/Midtrans VA & QRIS + mode simulasi demo portofolio) + generator PDF Invoice/Kwitansi | Memungkinkan demonstrasi alur langganan B2B secara utuh tanpa ketergantungan akun *merchant* produksi saat tahap portofolio. |
| **Testing & Observability** | **Vitest** (Unit/Integration/CTT/RLS), **Playwright** (E2E), **Sentry** (PII-redacted), **Structured JSON Logs**, endpoint `/api/health` | Memastikan keakuratan rumus psikometri, isolasi antar-tenant & antar-proyek, serta kesiapan produksi. |

---

## 8. Key Risks, Contradictions & Production Standards

### 8.1 Core Risks & Mitigations
1. **Koeksistensi Database Bersama di Supabase (`Analysis`):** Risiko paling kritis pada setup portofolio ini adalah migrasi atau *reset seed* yang tidak sengaja memengaruhi proyek lain di Supabase yang sama. **Mitigasi wajib:** Isolasi skema (`lokaajar`), tabel migrasi terpisah, larangan keras menjalankan `db:reset` global atau menyentuh skema `public`, serta skrip *seed/cleanup* yang dibatasi ketat hanya pada skema `lokaajar`.
2. **Kepatuhan UU PDP / PP No. 33/2026 (efektif 16 Jan 2027) & PP TUNAS (`External Research`):** Dirancang sejak awal dengan nol akun siswa permanen, *PII scrubbing* sebelum panggilan LLM, kebijakan privasi & *School DPA*, serta fitur hapus data tenant. *(Catatan portofolio: pemilihan region server Supabase mengikuti instance aktif saat ini; pemindahan ke region Jakarta `asia-southeast2` dicatat sebagai syarat wajib sebelum rilis komersial ke sekolah publik).*
3. **Batasan Anti-Curang Browser (`External Research`):** Browser tidak dapat memblokir *Android Floating Apps* dan `visibilitychange` rentan *false positive* notifikasi. Dimigasi dengan 3-strike lock + log durasi keluar + buka kunci cepat oleh guru + ekspektasi transparan di UI.
4. **Ketidaksesuaian Referensi (`Verified Reference`):** Seluruh konflik antar-dokumen referensi (`+guru` vs 1 email, batas 30/50/70 harian vs serentak, 14 hari vs 1 bulan, gating Paket Hemat) diselesaikan eksplisit dalam desain MVP ini dan akan dicatat di `DECISIONS.md`.

### 8.2 Production Engineering Non-Negotiables
Sejak awal implementasi, proyek menerapkan: *secret scanning* (Gitleaks) di pre-commit & CI, isolasi variabel lingkungan, 8 *automated quality gates* pada branch `main`, migrasi database *expand-and-contract* khusus skema `lokaajar`, pemisahan *system seed* vs *dummy fixture*, *security headers* (HSTS, CSP, `HttpOnly`/`Secure`/`SameSite`), *rate limiting*, observabilitas terstruktur, serta *runbook rollback*.

---

## 9. Confirmation Gate (`APPROVED`)
1. **Bagian 7 (Tech Stack berbasis Supabase + Next.js App Router + Strategi Koeksistensi Skema Khusus `lokaajar` + Better Auth terisolasi + Supabase Realtime/Storage)** pada **`PROJECT_BRIEF.md` v0.2.0** telah disetujui dan dikunci (`APPROVED`, 30 November 2026; tercatat pada `DECISIONS.md` `ADR-001`–`ADR-006`).