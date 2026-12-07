# DESIGN.md — Spesifikasi Desain UI/UX & Sistem Desain: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.2.0  
**Date:** 7 Desember 2026  
**Product Name:** **LokaAjar** (`APPROVED`)  
**Dependencies:** `PROJECT_BRIEF.md` (v0.2.0 — `APPROVED`), `PRD.md` (v0.1.0 — `APPROVED`)  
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

## 2. Sistem Token Desain (*Design Tokens* — *Enterprise Mod 2*)

Seluruh nilai warna di bawah mengadopsi sistem **Enterprise Mod 2** berbasis OKLCH (dengan padanan Hex) dan wajib memenuhi rasio kontras minimal **WCAG 2.1 AA** (`≥ 4,5:1` untuk teks normal, `≥ 3:1` untuk teks besar & komponen UI).

### 2.1 Palet Warna (Light Mode & Dark Mode)
| Peran Token | Light Mode (Default / Proyektor / Cetak) | Dark Mode (Kontras Tinggi) | Fungsi & Aturan Penggunaan |
| :--- | :--- | :--- | :--- |
| **Surface Canvas** (`--background`) | `#FDFDFF` (`oklch(0.9946 0.0026 286.3519)`) | `#0A0A0C` (`oklch(0.1457 0.0043 285.8570)`) | Latar belakang utama halaman. |
| **Surface Elevated** (`--card` / `--popover`) | `#FFFFFF` (`oklch(1 0 0)`) | `#121216` (`oklch(0.1840 0.0081 285.5768)`) | Panel kerja, tabel data, dialog, kartu soal. |
| **Surface Subtle** (`--muted`) | `#F1F1F8` (`oklch(0.9601 0.0093 286.2229)`) | `#1A1A24` (`oklch(0.2225 0.0194 284.7155)`) | Latar baris tabel selang-seling, header tabel, area input non-aktif. |
| **Border Hairline** (`--border` / `--input`) | `#E2E2EE` (`oklch(0.9163 0.0162 286.0759)`) | `#2A2A35` (`oklch(0.2897 0.0199 285.0881)`) | Garis pemisah struktural `1px` yang tajam. |
| **Text Primary** (`--foreground`) | `#0D0D12` (`oklch(0.1615 0.0105 285.1663)`) | `#F8F8FC` (`oklch(0.9803 0.0053 286.3017)`) | Judul, isi soal, nilai angka utama. |
| **Text Secondary** (`--muted-foreground`) | `#62627A` (`oklch(0.5052 0.0379 284.9640)`) | `#A1A1B5` (`oklch(0.7155 0.0288 285.6486)`) | Label form, metadata mapel/kelas, catatan waktu. |
| **Brand Primary** (`--primary`) | `#0F62FE` (`oklch(0.5565 0.2430 261.9529)`) | `#8C71FF` (`oklch(0.6449 0.2024 288.1131)`) | Aksi utama (*Primary CTA*), tab pilar aktif, tautan interaktif. |
| **Brand Primary Foreground** (`--primary-foreground`) | `#FFFFFF` (`oklch(1 0 0)`, `5,00:1` PASS) | `#0A0A0C` (`oklch(0.1457 0.0043 285.8570)`, `5,58:1–5,66:1` PASS) | Teks tombol aksi utama (lihat Guardrail WCAG `a`). |
| **Secondary** (`--secondary` / `--secondary-foreground`) | `#EDEBFF` / `#483D8B` (`oklch(0.9475 0.0268 290.4744)` / `oklch(0.4143 0.1248 286.0391)`) | `#1E1B3A` / `#D4CCFF` (`oklch(0.2434 0.0577 285.6789)` / `oklch(0.8684 0.0704 292.0563)`) | Tombol/chip sekunder dan penanda konteks ringan. |
| **Accent / Brand Tint** (`--accent` / `--accent-foreground`) | `#F0F2FF` / `#6B46FF` (`oklch(0.9634 0.0175 279.0619)` / `oklch(0.5553 0.2554 283.4559)`) | `#252445` / `#C7B8FF` (`oklch(0.2793 0.0598 283.1864)` / `oklch(0.8201 0.0997 293.7767)`) | Latar sorotan item aktif & lencana ber-tint (`4,78:1` Light, `8,28:1` Dark). |
| **Status Success** | `#047857` (Bg: `#ECFDF5`, Fg: `#065F46`) | `#34D399` (Bg: `#043B2C`, Fg: `#6EE7B7`) | Tersinkron, tuntas KKTP, jawaban benar, validasi lolos. |
| **Status Warning** | `#B45309` (Bg: `#FFFBEB`, Fg: `#92400E`) | `#FBBF24` (Bg: `#451A03`, Fg: `#FCD34D`) | Draft AI perlu ditinjau, sinyal lemah/tersimpan lokal, peringatan keluar halaman ke-1/ke-2. |
| **Status Danger** | `#B91C1C` (Bg: `#FEF2F2`, Fg: `#B91C1C`) | `#FCA5A5` (Bg: `#7F1D1D/45%` atau `#7F1D1D`, Fg: `#FEE2E2`) | Ujian terkunci (*3-strike lock*), belum tuntas KKTP, gagal impor (`≥ 4,5:1`). |
| **Status Info** | `#0369A1` (Bg: `#F0F9FF`, Fg: `#075985`) | `#7DD3FC` (Bg: `#082F49`, Fg: `#7DD3FC`) | Info sistem, status *Pustaka Bersama*, catatan sampel kecil ($N<15$). |

#### Guardrail Wajib WCAG 2.1 AA & Kepadatan UI (*Density*)
1. **Guardrail `a` — Kontras Tombol Utama Dark Mode & Permukaan Ber-tint:** Nilai bawaan *Enterprise Mod 2* memakai `#FFFFFF` di atas `#8C71FF` (`3,55:1` **FAIL** WCAG AA). LokaAjar **wajib** menimpa `--primary-foreground` pada Dark Mode menjadi `#0A0A0C` (`5,66:1` / `>= 5,58:1` **PASS**). Selain itu, teks di atas latar `--accent` / `--brand-tint` (`#F0F2FF` / `#252445`) wajib memakai `--accent-foreground` (`#6B46FF` / `#C7B8FF`, `4,78:1` / `8,28:1` **PASS**), bukan warna `primary` mentah (`4,49:1` / `4,18:1`).
2. **Guardrail `b` — Pelestarian Token Status Semantik LokaAjar:** Token status semantik (`Success`, `Warning`, `Danger` Light `#B91C1C` / Dark `#FCA5A5` di atas `#7F1D1D/45%` dengan teks `#FEE2E2`, dan `Info`) dipertahankan agar panel kunci 3-strike, status sinkronisasi offline, dan lencana analisis butir soal CTT tetap memenuhi kontras `>= 4,5:1`.
3. **Guardrail `c` — Skala Radius Adaptif & Elevasi Terkendali:** Memakai skala radius adaptif (`1.4rem` / `rounded-2xl` khusus untuk kartu luar dan dialog; `0.625rem–0.75rem` untuk tombol padat, input, dan kontrol tabel) serta mempertahankan border hairline `1px` yang dipadukan dengan bayangan elevasi halus *Enterprise Mod 2* hanya pada kartu, popover, dan dialog.

### 2.2 Tipografi
* **Font Antarmuka Utama (*UI & Soal*):** **`Inter`** (`--font-sans`), dengan *base letter tracking* `-0.01em` (`--tracking-normal: -0.01em`) agar teks padat tetap ringkas dan nyaman dibaca di layar staf maupun ponsel siswa.
* **Font Dokumen Cetak / Kop Sekolah:** **`Merriweather`** (`--font-serif`) untuk pratinjau judul kop surat formal dan dokumen cetak resmi.
* **Font Kode, Token Sesi & Angka Tabular (*Code & Tabular Numerals*):** **`JetBrains Mono`** (`--font-mono`) untuk kode sesi ujian, token pengawas, dan kode kupon/referensi, disertai kewajiban mengaktifkan `tabular-nums` (`font-variant-numeric: tabular-nums`) pada seluruh *timer* ujian, skor nilai, persentase KKTP, statistik CTT ($P, D, \alpha$), dan tabel presensi agar kolom angka sejajar vertikal.
* **Skala Tipografi Inti:**
  * `Display / Proyektor`: `28px–36px` (Bold) — soal & papan skor di layar proyektor kelas.
  * `Page Title`: `22px–24px` (SemiBold) — judul halaman ruang kerja guru.
  * `Section Heading`: `16px–18px` (SemiBold) — judul panel/tab.
  * `Body / Teks Soal`: `15px–16px` (Regular, *line-height* `1,6`) — optimal untuk membaca soal panjang di ponsel siswa tanpa lelah mata.
  * `Caption / Metadata`: `12px–13px` (Medium) — label kolom, status sinkronisasi, stempel waktu.

### 2.3 Tata Letak, Spasi & Elevasi
* **Grid Sistem:** Berbasis kelipatan `4px` (`0.25rem`; spasi standar: `8px`, `12px`, `16px`, `24px`, `32px`). Lebar konten maksimal workspace guru `1280px` (atau `fluid` pada layar Pantau Ujian & Buku Nilai lebar).
* **Radius Sudut (Adaptif):** `1.4rem` (`rounded-2xl`) untuk kartu luar (`Card`) dan modal/dialog (`DialogContent`), `0.625rem–0.75rem` (`rounded-md`/`rounded-lg`) untuk tombol padat, input, dropdown, dan tabel agar kepadatan kontrol terjaga, serta `9999px` (`rounded-full`) hanya untuk *status pill* kecil.
* **Elevasi:** Mengutamakan **border tipis `1px`** yang dipadukan dengan bayangan elevasi halus *Enterprise Mod 2* (`shadow-sm` / `shadow-md`) **hanya pada kartu, dropdown/popover, dan dialog**, tanpa bayangan berat pada elemen kerja padat.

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