# DESIGN.md — Spesifikasi Desain UI/UX & Sistem Desain: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.3.0  
**Date:** 11 Desember 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`), `LOKAAJAR_UI_REDESIGN_BLUEPRINT.md` (`APPROVED`)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Filosofi Desain & Identitas Visual Independen

### 1.1 Arah Estetika — *Editorial Academic Clarity*
LokaAjar dirancang sebagai ruang kerja akademik berstandar profesional yang mengutamakan **kecepatan eksekusi tugas, keterbacaan padat (*scannable*), dan ketenangan visual** saat dipakai guru menyusun administrasi maupun saat siswa mengerjakan ujian di ponsel berlayar kecil.

* **Anti-Kloning Referensi (`Approved Decision`):** LokaAjar secara eksplisit **tidak** meniru sidebar vertikal hijau tua, bilah CTA kuning mengambang, maupun tombol WhatsApp melayang milik dokumen referensi.
* **Prinsip Inti Desain:**
  1. **Task-First, Zero Bloat:** Hindari kartu dekoratif berlebihan, gradien generik, dan animasi yang memperlambat perangkat siswa kelas menengah/bawah.
  2. **Kejelasan Status Kritis:** Status penyimpanan jawaban offline, status sinyal, jumlah pelanggaran ujian, dan status kuota AI harus selalu terbaca dalam sekali lirik (*glanceable*).
  3. **Siap Cetak & Siap Proyektor:** Mode terang (*Light Mode*) dirancang setara dokumen cetak profesional dan tetap tajam pada proyektor kelas beresolusi rendah (720p/XGA); *Dark Mode* dirancang dengan kontras tinggi tanpa teks merah berkontras rendah (`NFR-006`).
  4. **Zero-Friction Mobile Student UX:** Layar siswa menghilangkan seluruh navigasi sekunder (*chrome-free*) agar fokus penuh pada butir soal dan mencegah sentuhan tidak sengaja.

---

## 2. Sistem Token Desain (*Design Tokens* — `PDR-003` *Editorial Academic Clarity*)

Seluruh nilai warna di bawah mengunci sistem **`PDR-003` (*Editorial Academic Clarity*)** (mengesampingkan *Enterprise Mod 2* `PDR-006`) dan wajib memenuhi rasio kontras minimal **WCAG 2.1 AA** (`≥ 4,5:1` untuk teks normal, `≥ 3:1` untuk teks besar & komponen UI, tanpa warna aksen ungu/violet).

### 2.1 Palet Warna (Light Mode & Dark Mode)
| Peran Token | Light Mode (Default / Proyektor / Cetak) | Dark Mode (Kontras Tinggi) | Fungsi & Aturan Penggunaan |
| :--- | :--- | :--- | :--- |
| **Surface Canvas** (`--background`) | `#FAF9F6` *(Warm Paper)* | `#0F141E` | Latar belakang utama halaman. |
| **Surface Elevated** (`--card` / `--popover`) | `#FFFFFF` *(Pure White)* | `#171F2E` | Panel kerja, kartu datar, tabel data, dialog, topbar. |
| **Surface Subtle** (`--muted`) | `#F1F3F7` | `#1F293B` | Latar baris tabel selang-seling, header tabel, bingkai alas pratinjau A4. |
| **Border Hairline** (`--border` / `--input`) | `#DDE2EC` | `#2D3A50` | Garis pemisah struktural `1px` yang tajam (`#94A3B8` / `#64748B` pada checkbox agar `≥ 3:1`). |
| **Text Primary** (`--foreground`) | `#111827` | `#F3F5F9` | Judul, isi soal, nilai angka utama (`> 15:1`). |
| **Text Secondary** (`--muted-foreground`) | `#4B5565` | `#A7B4C9` | Label form, metadata mapel/kelas, catatan waktu (`> 7:1`). |
| **Brand Primary** (`--primary`) | `#1E40AF` *(Deep Cobalt)* | `#60A5FA` | Aksi utama (*Primary CTA*), tab pilar aktif, tautan interaktif, beacon `LA`. |
| **Brand Primary Hover** (`--brand-primary-hover`) | `#1E3A8A` | `#93C5FD` | Status hover tombol utama. |
| **Brand Primary Foreground** (`--primary-foreground`) | `#FFFFFF` (`8,59:1` PASS) | `#0F141E` (`7,4:1` PASS) | Teks tombol aksi utama (lihat Guardrail WCAG `a`). |
| **Secondary** (`--secondary` / `--secondary-foreground`) | `#F1F3F7` / `#111827` | `#1F293B` / `#F3F5F9` | Tombol/chip sekunder netral tanpa warna ungu. |
| **Accent / Brand Tint** (`--accent` / `--accent-foreground`) | `#EFF6FF` / `#1E40AF` | `#172554` / `#93C5FD` | Pill kuota AI (`340/500 AI`), tag `RPM`, kotak ikon, opsi terpilih (`> 7,5:1` PASS). |
| **Status Success** | `#047857` (Bg: `#ECFDF5`, Fg: `#065F46`) | `#34D399` (Bg: `#064E3B`, Fg: `#6EE7B7`) | Tersinkron, aktif, tuntas KKTP, jawaban benar, validasi lolos. |
| **Status Warning** | `#B45309` (Bg: `#FFFBEB`, Fg: `#92400E`) | `#FBBF24` (Bg: `#78350F`, Fg: `#FCD34D`) | Draft AI perlu ditinjau, `Offline Save`, peringatan keluar halaman ke-1/ke-2. |
| **Status Danger** | `#B91C1C` (Bg: `#FEF2F2`, Fg: `#B91C1C`) | `#FCA5A5` (Bg: `#7F1D1D`, Fg: `#FEE2E2`) | Ujian terkunci (*3-strike lock*), belum tuntas KKTP, gagal impor (`≥ 4,5:1`). |
| **Status Info** | `#0369A1` (Bg: `#F0F9FF`, Fg: `#075985`) | `#38BDF8` (Bg: `#0C4A6E`, Fg: `#BAE6FD`) | Info sistem, status *Pustaka Bersama*, catatan sampel kecil ($N<15$). |

#### Guardrail Wajib WCAG 2.1 AA & Kepadatan UI (*Density*)
1. **Guardrail `a` — Kontras Tombol Utama & Permukaan Ber-tint:** Light Mode memakai `#FFFFFF` di atas `#1E40AF` (`8,59:1` **PASS**); Dark Mode memakai `#0F141E` di atas `#60A5FA` (`7,4:1` **PASS**). Teks di atas latar `--accent` / `--brand-tint` (`#EFF6FF` / `#172554`) memakai `#1E40AF` / `#93C5FD` (`> 7,5:1` **PASS**).
2. **Guardrail `b` — Pelestarian Token Status Semantik LokaAjar:** Token status semantik (`Success`, `Warning`, `Danger` Light `#B91C1C` / Dark `#FCA5A5` di atas `#7F1D1D` dengan teks `#FEE2E2`, dan `Info`) dipertahankan penuh untuk panel kunci 3-strike, status sinkronisasi offline, dan lencana analisis butir soal CTT dengan kontras `>= 4,5:1`.
3. **Guardrail `c` — Skala Radius Tegas & Elevasi Datar:** Radius dikunci pada `6px` (`0.375rem`) untuk tombol/input/segmen, `8px` (`0.5rem`) untuk kartu/panel/modal, dan `9999px` khusus *status pill* kecil. Seluruh kartu standar bersifat datar (`border: 1px solid #DDE2EC`, `shadow-none`); bayangan halus (`shadow-sm`/`shadow-md`) **hanya** untuk dropdown, popover, modal/dialog, dan *floating callout* hero.

### 2.2 Tipografi
* **Font Antarmuka Utama (*UI & Soal*):** **`Plus Jakarta Sans`** (`--font-sans`, fallback `Inter`, sans-serif) agar antarmuka akademik maupun teks soal panjang di ponsel siswa terbaca jernih.
* **Font Editorial & Kop Surat:** **`Instrument Serif`** (`--font-serif`, regular & italic) khusus *headline* Hero Landing Page dan judul pratinjau Kop Surat A4 formal.
* **Font Kode, Token Sesi & Angka Tabular (*Code & Tabular Numerals*):** **`JetBrains Mono`** (`--font-mono`) untuk kode sesi ujian, token pengawas, dan kode gabung sekolah, disertai kewajiban mengaktifkan `tabular-nums` (`font-variant-numeric: tabular-nums`) pada seluruh *timer* ujian, skor nilai, persentase KKTP, statistik CTT ($P, D, \alpha$), kuota AI, presensi, dan harga (`Rp990.000/tahun`) agar kolom angka sejajar vertikal.
* **Skala Tipografi Inti:**
  * `Hero Display`: `clamp(48px, 5.2vw, 76px)` (Desktop) / `34px–38px` (Mobile) — `Instrument Serif` khusus Hero Landing Page.
  * `Display / Proyektor`: `28px–36px` (Bold) — soal & papan skor di layar proyektor kelas.
  * `Page Title`: `22px–24px` (SemiBold) — judul halaman ruang kerja guru.
  * `Section Heading`: `16px–18px` (SemiBold) — judul panel/tab.
  * `Body / Teks Soal`: `15px–16px` (Regular, *line-height* `1,6`) — optimal untuk membaca soal panjang di ponsel siswa tanpa lelah mata.
  * `Caption / Metadata`: `12px–13px` (Medium) — label kolom, status sinkronisasi, stempel waktu.

### 2.3 Tata Letak, Spasi & Elevasi
* **Grid Sistem:** Berbasis kelipatan `4px` (`0.25rem`; spasi standar: `8px`, `12px`, `16px`, `24px`, `32px`). Lebar konten maksimal workspace guru `1280px` (atau `fluid` pada layar Pantau Ujian & Buku Nilai lebar).
* **Radius Sudut:** `8px` (`rounded-lg`) untuk kartu luar (`Card`), panel, dan modal/dialog (`DialogContent`); `6px` (`rounded-md`) untuk tombol, input, dropdown, dan segmen; serta `9999px` (`rounded-full`) hanya untuk *status pill* kecil.
* **Elevasi:** Mengutamakan **border datar `1px solid #DDE2EC` dengan `shadow-none`** pada seluruh kartu standar; bayangan halus (`shadow-sm` / `shadow-md`) **hanya** untuk dropdown/popover, dialog/modal, dan *floating callout* hero.

---

## 3. Arsitektur Informasi & Model Navigasi

### 3.1 Workspace Staf Sekolah (Desktop & Tablet)
Menggunakan **Navigasi 2 Tingkat Horizontal (*Top Workspace Switcher*)** agar ruang horizontal penuh tersedia untuk editor Modul Ajar, tabel Buku Nilai, dan matriks Analisis Butir Soal:

1. **Bilah Atas Utama (*Global Topbar*, tinggi `56px`):**
   * **Kiri:** Logo **LokaAjar** + Nama Sekolah Aktif.
   * **Tengah (4 Pilar Utama):**
     1. **`Kurikulum & Dokumen`** (`FR-004`, `FR-006`–`FR-008`)
     2. **`Bank Soal & Ujian`** (`FR-009`–`FR-013`)
     3. **`Analisis & Nilai`** (`FR-014`–`FR-015`)
     4. **`Permainan Kelas`** (`FR-016`)
   * **Kanan:** Tombol pencarian cepat **`Ctrl+K`**, indikator ringkas **Kuota AI**, **Pemilih Peran (*Role Switcher*)** (`Admin Sekolah ↔ Guru ↔ Pengawas`, `FR-002`), pengalih **Light/Dark Mode**, dan Menu Profil/Pengaturan Sekolah.
2. **Bilah Sub-Navigasi Kontekstual (*Secondary Tabs*, tinggi `44px`):**
   * Muncul tepat di bawah bilah utama sesuai pilar yang dipilih:
     * *Kurikulum & Dokumen:* `Dokumen Saya` | `Pustaka Bersama` | `Referensi CP 13/2025`
     * *Bank Soal & Ujian:* `Bank Soal` | `Ujian Kelas` | `PTS/PAS Sekolah` *(tampil bagi Admin/Pengawas)*
     * *Analisis & Nilai:* `Analisis Butir Soal` | `Buku Nilai & e-Rapor` | `Presensi Kelas`
     * *Permainan Kelas:* `Buat Sesi Game` | `Riwayat & Rekap Salah`
     * *Pengaturan Sekolah (khusus `SCHOOL_ADMIN`):* `Identitas & Kop` | `Guru & Peran` | `Kelas & Siswa` | `Langganan & Kuota` | `Privasi & Data`
3. **Mode Fokus Layar Penuh (*Distraction-Free Mode*):**
   * Otomatis tersedia pada **Layar Pantau Pengawas Ujian (`FR-012`)** dan **Layar Proyektor Game (`FR-016`)** dengan menyembunyikan bilah atas sehingga 100% area layar digunakan untuk memantau siswa atau menampilkan permainan.

### 3.2 Antarmuka Siswa (Mobile-First, Zero-Chrome)
* Tidak ada sidebar, tidak ada menu navigasi sekolah, tidak ada tombol profil/logout permanen.
* **Header Minimal (`48px`):** Judul singkat ujian/game + **Indikator Status Sinkronisasi/Sinyal** + **Timer Hitung Mundur (`tabular-nums`)** + tombol daftar nomor soal.
* **Area Utama:** 1 soal per layar (atau tampilan vertikal ringan untuk tipe menjodohkan) dengan jarak antar opsi minimal `12px` dan tinggi area sentuh opsi minimal `48px` (`NFR-006`).
* **Footer Tetap (*Sticky Bottom Bar*):** Tombol `Sebelumnya`, `Ragu-ragu`, dan `Berikutnya` / `Kumpulkan`.

---

## 4. Inventaris Layar Inti (*Screen Inventory*)

| Kode Layar | Nama Layar | Peran | Referensi FR | Struktur Tata Letak Utama |
| :--- | :--- | :--- | :--- | :--- |
| **`SCR-01`** | Masuk & Registrasi Sekolah | Admin / Guru | `FR-001`, `FR-002` | Form terpusat (1 kolom); tab `Masuk` dan `Daftar Sekolah (Uji Coba 30 Hari)`; dukungan *Kode Gabung Sekolah* bagi guru. |
| **`SCR-02`** | Beranda Kerja (*Task Hub*) | Admin / Guru | `FR-001`–`FR-016` | Aksi cepat 4 pilar, daftar ujian aktif/mendatang hari ini, dokumen terakhir disunting, dan ringkasan kuota AI/guru. |
| **`SCR-03`** | Pengaturan Sekolah, Guru & Impor Siswa | `SCHOOL_ADMIN` | `FR-001`–`FR-003`, `FR-005` | Tab konfigurasi kop surat (pratinjau langsung), tabel guru + lencana multi-peran, *wizard* impor `.xlsx` siswa dengan validasi per baris, serta kartu paket langganan + unduh Invoice/Kwitansi PDF. |
| **`SCR-04`** | Generator & Editor Dokumen Kurikulum | `TEACHER` | `FR-004`, `FR-006`, `FR-007` | Tata letak *Split-View* (Desktop): panel kiri form terpandu (Mapel/Fase → CP otomatis, Minggu Efektif/JP, Dimensi Profil Lulusan, Fasilitas Kelas) + indikator biaya `1 unit AI`; panel kanan editor terstruktur dengan tab `RPM/Modul Ajar | LKPD | Rubrik | Instrumen | Refleksi`, banner wajib *"Draft AI — perlu ditinjau guru"*, dan tombol `Unduh Word` / `Unduh PDF`. |
| **`SCR-05`** | Pustaka Bersama Sekolah | Admin / Guru | `FR-008` | Filter Mapel/Fase/Jenis Dokumen + kartu daftar ringkas dengan tombol `Pratinjau` dan `Salin ke Dokumen Saya`. |
| **`SCR-06`** | Bank Soal & Impor Word/Excel | `TEACHER` | `FR-009` | Tabel padat dengan filter Mapel, Topik, Tipe (4 jenis), dan Kesulitan; aksi `Buat Manual`, `Impor Word/Excel (0 Kuota AI)`, dan `Buat dengan AI`. |
| **`SCR-07`** | Konfigurasi Ujian & Orkestrasi PTS/PAS | Guru / Admin | `FR-010`, `FR-013` | Form pengaturan sesi (durasi, mode ketat, 3-strike, acak soal, KKTP) + tampilan khusus Admin untuk pembagian ruang, penetapan pengawas, generator Token Sesi 6 karakter, dan cetak PDF Kartu Peserta / Daftar Hadir / *Berita Acara*. |
| **`SCR-08`** | Layar Pantau Ujian (*Live Proctor*) | Guru / Pengawas | `FR-012`, `FR-013` | Strip 5 metrik status (`Mengerjakan`, `Di Luar Halaman`, `Terkunci`, `Sinyal Bermasalah`, `Selesai`) + stempel pembaruan 10 detik; panel atas khusus **"Perlu Tindakan"** (daftar siswa terkunci dengan tombol satu klik `Buka Kunci`, `Kumpulkan Paksa`, `Reset Perangkat`); tabel peserta dengan kolom durasi keluar halaman (mis. `2x · 6 dtk`). |
| **`SCR-09`** | Hasil Ujian, Koreksi Esai & Analisis CTT | Guru / Admin | `FR-014` | Ringkasan statistik kelas (Rata-rata, Tertinggi/Terendah, % Tuntas KKTP, Reliabilitas KR-20/Alpha + catatan jika $N<15$); tab `Rekap Siswa & Koreksi Esai` (panel samping koreksi esai manual), tab `Analisis Butir Soal` (tabel $P$, $D$, pengecoh, lencana `Pakai Lagi / Perbaiki / Ganti`), dan tab `Remedial & Pengayaan KKTP` (pengelompokan siswa + materi belum dikuasai + tombol `Unduh PDF Berkop` & `Ekspor Excel`). |
| **`SCR-10`** | Buku Nilai, Presensi & Ekspor e-Rapor | `TEACHER` | `FR-015` | Grid nilai bergaya spreadsheet per Kelas × Mapel × Semester dengan tombol **`Ambil dari Ujian Online`**, tab `Presensi Pertemuan`, dan dialog **`Ekspor Excel (Format e-Rapor / Rekap Lengkap)`**. |
| **`SCR-11`** | Lobby & Proyektor Permainan Kelas | `TEACHER` | `FR-016` | Pemilihan 3 mode (`Kuis Serentak`, `Tarik Tambang Tim`, `Tantangan Kelas`) + opsi `Mode Tanpa Proyektor / PR`; layar proyektor berfont besar menampilkan QR/Kode, jumlah peserta bergabung, visualisasi permainan real-time, dan layar akhir **"Topik Paling Banyak Salah"**. |
| **`SCR-12`** | Gerbang Masuk & Pra-Ujian Siswa (Mobile) | `STUDENT` | `FR-010`, `FR-012` | Input Kode Sesi + PIN (atau hasil pindai QR) → pilih nama dari daftar kelas → **Layar Persiapan Singkat**: 3 poin aturan mode ketat + anjuran aktifkan *Mode Jangan Ganggu (DND)* + tombol `Mulai Ujian`. |
| **`SCR-13`** | Runner Ujian & Game Siswa (Mobile) | `STUDENT` | `FR-010`–`FR-012`, `FR-016` | Layar ultra-ringan 1 soal per tampilan, *pill* status sinkronisasi lokal/server, *drawer* peta nomor soal (terjawab/ragu-ragu), serta tampilan khusus kontroler 3 mode game (tombol opsi besar & tombol `TARIK!` untuk Tarik Tambang). |

---

## 5. Alur Kerja Kritis & Manajemen State UX

### 5.1 State Sinkronisasi Offline Ujian Siswa (`FR-011`, `NFR-003`)
Indikator di header siswa wajib membedakan 4 state secara eksplisit (ikon + warna + teks, tidak hanya warna):
1. **`Tersinkron` (Hijau/Emerald):** Semua jawaban telah terkonfirmasi tersimpan di server.
2. **`Menyimpan...` (Netral):** Proses *batch upsert* sedang berjalan.
3. **`Tersimpan di HP — Menunggu Sinyal` (Kuning/Amber):** Koneksi terputus, jawaban aman di `IndexedDB`; menampilkan jumlah jawaban tertunda tanpa memblokir siswa melanjutkan soal berikutnya.
4. **`Waktu Habis — Menyinkronkan` (Amber → Hijau/Merah):** Saat waktu berakhir dalam kondisi offline, layar menampilkan hitung mundur jendela tenggang (*30–60 detik*) dengan instruksi jelas untuk segera mendekat ke area sinyal agar jawaban terkirim sebelum batas *cut-off*.

### 5.2 State Machine Pengawasan Ketat (*3-Strike Lock*, `FR-012`)
* **Pelanggaran ke-1:** Modal peringatan ringan (*"Terdeteksi keluar halaman ujian (1/3). Pastikan Mode Jangan Ganggu aktif."*), tombol `Lanjutkan Ujian`.
* **Pelanggaran ke-2:** Modal peringatan tegas (*"Peringatan terakhir (2/3). Keluar sekali lagi akan mengunci ujian hingga dibuka oleh guru."*).
* **Pelanggaran ke-3 (`LOCKED`):** Layar soal tertutup penuh oleh panel kunci berwarna merah berkontras tinggi dengan pesan menenangkan: *"Ujian dikunci karena keluar halaman 3 kali. Jawaban Anda yang sudah terisi tetap aman. Minta guru/pengawas menekan Buka Kunci pada nama Anda."* Layar melakukan *polling* ringan untuk terbuka otomatis segera setelah guru menekan `Buka Kunci`.

### 5.3 Alur *Human-in-the-Loop* AI (`FR-006`)
* **Sebelum Generate:** Tampilkan estimasi konsumsi kuota secara eksplisit (mis. `Menggunakan 1 unit AI · Sisa 482/500`).
* **Saat Proses:** Tampilkan *skeleton* terstruktur per bagian dokumen (bukan layar kosong) dengan tombol batal aman.
* **Pasca Generate:** Banner kuning permanen di bagian atas dokumen (*"Hasil AI adalah draf awal — wajib ditinjau guru sebelum dicetak/digunakan"*). Jika terjadi *timeout*/gagal API AI, tampilkan pesan error ramah dengan konfirmasi bahwa **kuota AI tidak terpotong**.

### 5.4 Alur Validasi Impor Excel (`FR-003`, `FR-009`)
* 3 langkah linear (*Stepper*): `1. Unduh Template & Unggah File` → `2. Pratinjau & Validasi Baris` (menyorot baris gagal beserta alasan spesifik seperti *duplikat NIS* atau *kunci jawaban kosong*) → `3. Konfirmasi Impor` (opsi impor hanya baris valid atau perbaiki file terlebih dahulu).

---

## 6. Responsivitas, Aksesibilitas (WCAG 2.1 AA) & Desain Cetak

### 6.1 Strategi Breakpoint
* **Mobile (`360px–639px`):** Target utama **Siswa (`SCR-12`, `SCR-13`)** dan akses darurat layar pantau guru. Seluruh tombol aksi & opsi jawaban wajib berukuran minimal `44×44 px` dengan jarak antar elemen `≥ 8px`.
* **Tablet (`640px–1023px`):** Tata letak 1–2 kolom adaptif untuk guru mengoreksi esai atau mengawasi ruang ujian.
* **Desktop & Proyektor (`≥ 1024px` & Rasio `16:9` 720p/1080p):** Target utama **Guru & Admin (`SCR-02`–`SCR-11`)**. Layar proyektor game (`SCR-11`) dirancang aman pada resolusi minimum `1280×720` tanpa perlu menggulir (*zero-scroll*).

### 6.2 Kepatuhan Aksesibilitas (`NFR-006`)
* **Jangan Bergantung pada Warna Semata:** Seluruh status (tuntas/remedial, tersinkron/offline, terkunci/aktif) wajib menyertakan ikon dan teks label eksplisit.
* **Navigasi Keyboard & Fokus:** Cincin fokus (*focus ring*) jelas minimal `2px` pada seluruh tombol, input, dan tabel guru; dukungan penuh pintasan `Ctrl+K` dan penutupan modal dengan `Esc`.
* **Preferensi Gerak (*Reduced Motion*):** Mematuhi `prefers-reduced-motion` sistem operasi—khususnya pada animasi **Tarik Tambang Tim** dan **Tantangan Kelas**.

### 6.3 Standar Tata Letak Cetak & Ekspor PDF
* Seluruh PDF resmi (**Prota/Promes/RPM/LKPD**, **Laporan Analisis Butir Soal & Remedial KKTP**, **Berita Acara PTS/PAS**, dan **Invoice/Kwitansi**) menggunakan ukuran standar **A4 Portrait** (atau **A4 Landscape** khusus matriks Prota/Promes lebar), margin cetak konsisten (`20 mm`), kop surat otomatis dari `FR-001`, dan aturan anti-potong tabel/blok tanda tangan antar halaman.

---

## 7. Inventaris Komponen UI Inti (*Konseptual — Bebas Kode*)

Menggunakan primitif **shadcn/ui** sebagai fondasi yang dikustomisasi sesuai token *Editorial Academic Clarity*:
* **Navigasi & Struktur:** `TopWorkspaceNav`, `RoleSwitcherDropdown`, `CommandPalette`, `ContextualSubTabs`, `FullscreenFocusWrapper`.
* **Data & Formulir:** `GuidedCurriculumForm`, `DenseDataTable` (dengan penyortiran, filter, dan angka tabular), `ExcelImportStepper`, `RichStructuredDocumentEditor`, `InlineScoreInput`.
* **Ujian & Real-Time:** `SyncStatusPill`, `ServerCountdownTimer`, `QuestionNavigatorDrawer`, `StrikeLockOverlay`, `ProctorMetricStrip`, `ActionRequiredAlertBar`.
* **Analitik & Permainan:** `PsychometricQualityBadge` (`Pakai Lagi / Perbaiki / Ganti`), `KktpDistributionBar`, `GameLobbyQrCard`, `TugOfWarArenaCanvas`, `CoopBossHealthBar`.