# PRD.md — Product Requirements Document: LokaAjar

**Document Status:** `APPROVED`  
**Version:** 0.1.0  
**Date:** 30 November 2026  
**Product Name:** **LokaAjar** (`APPROVED` — referensi `PROJECT_BRIEF.md` v0.2.0)  
**Target Release:** Phase 1 MVP (4 Pilar Terintegrasi)  
**Documentation Language:** Bahasa Indonesia (`APPROVED`)

---

## 1. Tujuan Dokumen & Referensi Baseline

Dokumen ini mendefinisikan kebutuhan fungsional (`FR-XXX`), kebutuhan non-fungsional (`NFR-XXX`), aturan bisnis, matriks peran & hak akses, alur kerja utama, serta kriteria penerimaan (*Acceptance Criteria*) untuk **LokaAjar Phase 1 MVP**. Seluruh spesifikasi pada dokumen ini mengacu pada keputusan yang telah dikunci di `PROJECT_BRIEF.md` (v0.2.0) dan menjadi kontrak utama bagi dokumen `DESIGN.md`, `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_PRIVACY.md`, `API_CONTRACTS.md`, dan `TESTING_STRATEGY.md`.

### Legenda Prioritas & Status
* **`P0` (Launch Blocker):** Wajib selesai dan terverifikasi sebelum rilis MVP.
* **`P1` (Core MVP):** Bagian inti MVP yang melengkapi nilai produk utama.
* **`P2` (Post-MVP / Phase 2):** Ditunda secara eksplisit ke fase berikutnya.
* **`P3` (Future / Reconsider):** Fitur opsional masa depan atau tidak diprioritaskan.

---

## 2. Profil Pengguna, Peran & Matriks Hak Akses (RBAC)

LokaAjar menerapkan model **1 Email Multi-Peran (*Single-Email Multi-Role RBAC*)** untuk staf sekolah (`Approved Decision`, menyelesaikan kontradiksi `+guru` pada dokumen referensi) serta model **Tanpa Akun Permanen** untuk siswa.

### 2.1 Definisi Peran
1. **Admin Sekolah (`SCHOOL_ADMIN`):** Kepala Sekolah, Wakasek Kurikulum, atau Operator IT/Tata Usaha yang mengelola identitas sekolah, kop surat, kelas, mapel, akun guru, impor data siswa, orkestrasi ruang PTS/PAS, arsip sekolah, dan langganan.
2. **Guru (`TEACHER`):** Pendidik yang menyusun dokumen kurikulum, mengelola bank soal, melaksanakan ujian kelas, memantau ujian, meninjau hasil & analisis butir soal, mengelola presensi/buku nilai, serta menjalankan permainan kelas.
3. **Pengawas Ujian (`PROCTOR`):** Peran kontekstual yang diberikan kepada guru/staf pada sesi ruang PTS/PAS tertentu untuk membacakan token, memantau pelanggaran, membuka kunci siswa, menambah waktu darurat, dan mencetak *Berita Acara*.
4. **Siswa (`STUDENT` — Sesi Sementara):** Peserta didik yang masuk melalui browser ponsel menggunakan QR/Kode Sesi + PIN + pencocokan identitas dari daftar kelas (tanpa akun permanen dan tanpa instalasi aplikasi).

### 2.2 Matriks Hak Akses Tingkat Tinggi
| Kapabilitas | `SCHOOL_ADMIN` | `TEACHER` | `PROCTOR` (per Sesi) | `STUDENT` (Sesi) |
| :--- | :---: | :---: | :---: | :---: |
| Kelola profil sekolah, kop surat, tahun ajaran, langganan | Ya | Tidak | Tidak | Tidak |
| Kelola akun guru, kelas, mapel, impor Excel siswa | Ya | Lihat saja (kelas ampuan) | Tidak | Tidak |
| Beralih peran (*Role Switcher*) dalam 1 email | Ya (jika juga Guru/Pengawas) | Ya (jika juga Admin/Pengawas) | Ya | Tidak |
| Susun & edit Prota, Promes, ATP, RPM/Modul Ajar, LKPD | Lihat & Ekspor (Semua) | Buat, Edit, Hapus (Milik sendiri) + Lihat *Pustaka Bersama* | Tidak | Tidak |
| Kelola Bank Soal (Manual, Impor Word/Excel, AI) | Lihat (Semua) | Buat, Edit, Hapus (Milik sendiri / Bersama) | Tidak | Tidak |
| Buat & jalankan Ujian Kelas (*PH / Sumatif*) | Lihat Rekap | Ya (Penuh) | Tidak | Ikut Ujian |
| Kelola jadwal ruang, token & pengawas PTS/PAS | Ya (Penuh) | Lihat (Mapel ampuan) | Pantau Ruang, Buka Kunci, Cetak *Berita Acara* | Ikut Ujian |
| Lihat Analisis Butir Soal (CTT) & Daftar Remedial KKTP | Ya (Semua Kelas) | Ya (Kelas ampuan) | Tidak | Tidak |
| Kelola Presensi, Buku Nilai & Ekspor Format e-Rapor | Lihat & Ekspor | Ya (Kelas ampuan) | Tidak | Tidak |
| Jalankan 3 Mode Permainan Kelas & Mode PR | Lihat | Ya (Host) | Tidak | Ikut Bermain |

---

## 3. Kebutuhan Fungsional (`FR-XXX`)

### Pilar 1: Inti Tenant, Identitas, Kurikulum & Langganan (`P0`)

#### `FR-001` — Registrasi Sekolah & Isolasi Multi-Tenant (`P0`)
* **User Story:** Sebagai Admin Sekolah/Bimbel, saya ingin mendaftarkan instansi saya dan langsung mendapatkan ruang kerja terisolasi agar data sekolah saya tidak pernah dapat dilihat oleh sekolah lain.
* **Aturan Bisnis:**
  * Mendukung jenjang: `SD/MI`, `SMP/MTs`, `SMA/MA`, `SMK/MAK`, dan `Lembaga Kursus / Bimbel` (boleh memilih lebih dari satu jenjang).
  * Setiap entitas data sekolah wajib terikat pada `tenant_id` dengan isolasi tingkat baris (*PostgreSQL RLS*, lintas referensi `SEC-002`).
  * Pengaturan identitas instansi mencakup: Nama Sekolah/Lembaga, NPSN (opsional untuk bimbel), Alamat, Logo/Kop Surat, Nama Kepala Sekolah, NIP, dan Tahun Ajaran aktif.
* **Acceptance Criteria:**
  * Pendaftaran baru membuat 1 tenant terisolasi + 1 akun `SCHOOL_ADMIN` + paket awal **Uji Coba Gratis (30 hari, 100 unit AI)**.
  * Permintaan akses data antar `tenant_id` yang berbeda selalu ditolak di sisi server dan database (`HTTP 403/404`, nol kebocoran baris).

#### `FR-002` — Autentikasi 1 Email Multi-Peran & Manajemen Akun Guru (`P0`)
* **User Story:** Sebagai Kepala Sekolah/Operator yang juga mengajar, saya ingin memakai satu alamat email yang sama untuk berperan sebagai Admin, Guru, sekaligus Pengawas tanpa membuat akun email kedua (`+guru`).
* **Aturan Bisnis:**
  * Satu akun pengguna dapat memiliki kombinasi peran (`SCHOOL_ADMIN`, `TEACHER`, `PROCTOR`) dalam satu tenant dan berpindah konteks peran langsung dari bilah atas aplikasi (*Role Switcher*).
  * Admin dapat menambah guru secara manual, mengundang via email, atau mengaktifkan **Kode Gabung Sekolah** yang dibatasi sesuai kuota guru pada paket aktif.
* **Acceptance Criteria:**
  * Pengguna dengan peran ganda dapat berpindah tampilan Admin ↔ Guru dalam <1 detik tanpa *logout*.
  * Penambahan guru melebihi batas paket (mis. >10 guru pada Paket Hemat) ditolak dengan pesan jelas yang mengarahkan ke menu Langganan.

#### `FR-003` — Manajemen Kelas, Mata Pelajaran & Impor Massal Siswa via Excel (`P0`)
* **User Story:** Sebagai Admin Sekolah, saya ingin mengimpor daftar kelas dan siswa dari file Excel (termasuk hasil ekspor Dapodik) agar tidak perlu mengetik ratusan nama siswa satu per satu.
* **Aturan Bisnis:**
  * Menyediakan template Excel (`.xlsx`) siap unduh berisi kolom minimal: `Nama Lengkap`, `Kelas`, `Nomor Induk / NIS` (opsional/unik per tenant), dan `Jenis Kelamin` (opsional).
  * Sistem memvalidasi baris sebelum simpan, menampilkan pratinjau kesalahan per baris (duplikat, kolom kosong), dan memungkinkan impor parsial atau penuh.
  * Siswa yang diimpor **tidak dibuatkan akun login permanen**; data daftar siswa hanya digunakan untuk pencocokan sesi ujian, presensi, dan buku nilai.
* **Acceptance Criteria:**
  * Impor 500 baris siswa dari `.xlsx` selesai dalam <5 detik dengan ringkasan jumlah berhasil dan daftar baris gagal yang jelas.

#### `FR-004` — Basis Data Referensi Kurikulum Permendikdasmen No. 13 Tahun 2025 (`P0`)
* **User Story:** Sebagai Guru, saya ingin memilih jenjang, fase, dan mata pelajaran lalu sistem otomatis mengisi *Capaian Pembelajaran (CP)* resmi dan opsi *8 Dimensi Profil Lulusan* sesuai Permendikdasmen No. 13/2025.
* **Aturan Bisnis:**
  * Basis data sistem memuat *system seed* terstruktur untuk Fase A–F (SD–SMA/SMK), *Capaian Pembelajaran (CP)* per mapel/fase, dan *8 Dimensi Profil Lulusan* (*Keimanan & Ketakwaan, Kewargaan, Penalaran Kritis, Kreativitas, Kolaborasi, Kemandirian, Kesehatan, Komunikasi*).
  * Data referensi kurikulum dikelola terpusat (mudah diperbarui tanpa mengubah kode aplikasi jika regulasi berubah).
* **Acceptance Criteria:**
  * Saat guru memilih `Jenjang + Kelas/Fase + Mapel`, CP resmi terisi otomatis tanpa mengetik ulang dan tanpa mengonsumsi kuota AI.

#### `FR-005` — Manajemen Paket Langganan, Kuota AI & Simulasi Pembayaran (`P1`)
* **User Story:** Sebagai Admin Sekolah, saya ingin memantau sisa kuota guru, kuota AI bulanan, batas peserta ujian serentak, serta melakukan peningkatan paket atau top-up kuota AI lengkap dengan dokumen tagihan/kwitansi.
* **Aturan Bisnis:**
  * Menggunakan struktur paket baseline `PROJECT_BRIEF.md` Bagian 6:
    * **Uji Coba Gratis:** 30 hari, ≤10 guru, 100 unit AI, kuis harian tanpa batas, maks. 60 serentak, tanpa tagihan otomatis setelah berakhir.
    * **Hemat:** Rp99.000/bln atau Rp990.000/thn, ≤10 guru, 500 unit AI/bln, maks. 60 serentak.
    * **Standar:** Rp199.000/bln atau Rp1.990.000/thn, ≤25 guru, 1.500 unit AI/bln, maks. 200 serentak.
    * **Sekolah Besar:** Rp349.000/bln atau Rp3.490.000/thn, ≤50 guru, 3.500 unit AI/bln, maks. 500 serentak.
  * **Aturan Konsumsi Unit AI:** `1 unit AI` = 1 dokumen kurikulum lengkap (Prota / Promes / ATP / RPM / LKPD) ATAU hingga 20 butir soal AI ATAU 1 set kuis/game baru via AI. Impor Word/Excel dan penulisan manual mengonsumsi **0 unit AI**.
  * Mendukung top-up **+100 unit AI** kapan saja tanpa naik paket (harga baseline **Rp25.000**, dapat dikonfigurasi).
  * Menyediakan adapter pembayaran (Virtual Account / QRIS Sandbox + mode simulasi demo portofolio) dan generator PDF **Surat Penawaran Harga, Invoice, dan Kwitansi SPJ**.
* **Acceptance Criteria:**
  * Pemotongan kuota AI terjadi secara atomik (*transactional*) hanya ketika respons AI berhasil dibuat; kegagalan API AI otomatis mengembalikan (*rollback*) kuota.
  * Admin dapat mengunduh PDF Invoice & Kwitansi berkop resmi LokaAjar untuk setiap transaksi.

---

### Pilar 2: Administrasi Guru Berbantuan AI — *Draft-First* (`P0`)

#### `FR-006` — Penyusunan Dokumen Kurikulum Terhubung (Prota, Promes, ATP, RPM/Modul Ajar, LKPD) (`P0`)
* **User Story:** Sebagai Guru, saya ingin menyusun Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD secara saling terhubung menggunakan konteks sekolah saya (minggu efektif, JP/pekan, fasilitas kelas) agar hasilnya relevan dan tidak generik.
* **Aturan Bisnis:**
  * Input terpandu wajib mencakup: Mapel, Kelas/Fase, Topik/Elemen CP (terisi otomatis dari `FR-004`), Jumlah Minggu Efektif & JP/pekan (untuk hitung otomatis total JP pada Prota/Promes), Praktik Pedagogis (*Inkuiri, Problem-Based, Project-Based*, dll.), *Dimensi Profil Lulusan*, serta profil singkat fasilitas kelas (mis. *tanpa proyektor / tanpa lab*).
  * Mendukung 2 format rencana pelaksanaan: **RPM (*Pembelajaran Mendalam*: Identifikasi → Desain Pembelajaran → Pengalaman Belajar [Memahami, Mengaplikasi, Merefleksi] → Asesmen)** dan **Modul Ajar standar**, lengkap dengan sub-tab **LKPD, Rubrik, Instrumen, dan Refleksi**.
  * Data identitas sekolah (`Instansi, Tahun Ajaran, Guru, Kepala Sekolah`) terisi otomatis di seluruh dokumen.
  * **Human-in-the-Loop Wajib:** Setiap dokumen hasil AI menampilkan banner peringatan permanen *"Hasil AI adalah draf awal — wajib ditinjau dan disesuaikan oleh guru sebelum digunakan"* serta editor teks terstruktur penuh.
  * **Privasi AI (`SEC-005`):** Tidak ada data pribadi siswa (*nama, NIS, nilai*) yang pernah dikirimkan ke penyedia LLM.
* **Acceptance Criteria:**
  * Guru dapat membuat 1 set dokumen RPM + LKPD terpandu dalam <30 detik, menyunting setiap bagian secara langsung, dan menyimpan riwayat perubahan (*updated_at*).
  * Perubahan alokasi JP pada Prota/Promes langsung menghitung ulang total JP secara deterministik di aplikasi (bukan mengandalkan hitungan aritmatika LLM).

#### `FR-007` — Ekspor Dokumen Administrasi (DOCX & PDF Berkop Sekolah) (`P0`)
* **User Story:** Sebagai Guru, saya ingin mengunduh Prota, Promes, ATP, RPM/Modul Ajar, dan LKPD ke format Microsoft Word (`.docx`) untuk penyuntingan lanjutan atau PDF siap cetak berkop sekolah.
* **Acceptance Criteria:**
  * File `.docx` terbuka rapi di Microsoft Word dan Google Docs dengan tabel, heading, serta blok tanda tangan (Guru & Kepala Sekolah) yang utuh.
  * File `.pdf` menyertakan kop surat/logo sekolah dari pengaturan tenant (`FR-001`).

#### `FR-008` — Pustaka Bersama Sekolah (*Shared Library*) (`P1`)
* **User Story:** Sebagai Guru, saya ingin membagikan Modul Ajar atau paket soal saya ke *Pustaka Bersama* sekolah agar rekan guru sejawat pada mapel/jenjang yang sama dapat menduplikasi dan menyesuaikannya.
* **Aturan Bisnis:**
  * Setiap dokumen memiliki status visibilitas: `Pribadi (Dokumen Saya)` atau `Pustaka Bersama (Internal Sekolah)`.
  * Guru lain dalam tenant yang sama dapat melihat dan melakukan *"Salin ke Dokumen Saya"* tanpa mengubah dokumen asli pembuatnya.
* **Acceptance Criteria:**
  * Dokumen berstatus `Pustaka Bersama` hanya dapat dilihat oleh guru dan admin pada `tenant_id` yang sama.

---

### Pilar 3: Bank Soal, CBT Ponsel Anti-Curang, PTS/PAS & Analisis Otomatis (`P0`–`P1`)

#### `FR-009` — Bank Soal 4 Tipe & Impor Word/Excel (`P0`)
* **User Story:** Sebagai Guru, saya ingin membuat soal secara manual, mengimpor file Word/Excel soal lama saya tanpa mengurangi kuota AI, atau membuat draf soal baru dengan bantuan AI.
* **Aturan Bisnis:**
  * Mendukung **4 tipe soal**:
    1. **Pilihan Ganda (PG)** (4 atau 5 opsi, 1 kunci jawaban, mendukung gambar opsional).
    2. **Isian Singkat** (mendukung beberapa variasi kunci jawaban benar & opsi *case-insensitive*).
    3. **Menjodohkan** (pasangan premis–respons 1-ke-1).
    4. **Esai / Uraian** (dengan rubrik/pedoman penskoran manual oleh guru).
  * Metadata per soal: Mapel, Kelas/Fase, Topik/Materi (untuk analisis penguasaan materi), Tingkat Kesulitan (`Mudah / Sedang / Sulit`), dan Bobot Skor.
  * Impor dari template `.xlsx` dan `.docx` terstruktur tidak mengonsumsi kuota AI (`0 unit AI`).
* **Acceptance Criteria:**
  * Guru dapat mengimpor 40 soal campuran dari template Excel, melihat pratinjau validasi, dan menyimpannya ke Bank Soal dalam 1 alur kerja.

#### `FR-010` — Pembuatan Paket Ujian & Akses Siswa Tanpa Akun (`P0`)
* **User Story:** Sebagai Guru, saya ingin membuat sesi ujian online dari Bank Soal lalu membagikan QR/Kode Sesi + PIN agar siswa bisa langsung mengerjakan di browser ponsel mereka tanpa mendaftar akun.
* **Aturan Bisnis:**
  * Konfigurasi ujian: Judul, Kelas peserta, Durasi (menit), Jadwal buka–tutup, Mode Pengawasan (`Ketat` default / `Santai`), Batas pelanggaran kunci (default: `3x` keluar halaman), Pengacakan urutan soal & opsi jawaban per siswa, Tampilkan skor otomatis (Ya/Tidak), serta ambang **KKTP** (default `75`).
  * Siswa membuka tautan/memindai QR → memasukkan Kode Sesi + PIN → memilih/mencocokkan namanya dari daftar kelas terdaftar → sistem mengikat sesi ke **1 perangkat aktif** (*1-device session binding*) melalui `HttpOnly` signed cookie + token perangkat.
  * Jika siswa mencoba masuk dengan nama yang sama dari perangkat kedua saat sesi masih aktif, sistem menolak kecuali di-reset oleh Guru/Pengawas.
* **Acceptance Criteria:**
  * Siswa dapat masuk dari browser mobile (Chrome/Safari) ke layar soal pertama dalam ≤3 langkah tanpa mengetik email/kata sandi.
  * *Timer* ujian bersumber dari waktu server (*server-authoritative*); mengubah jam sistem di ponsel siswa tidak menambah waktu ujian.

#### `FR-011` — Ketahanan Offline (`IndexedDB`) & Sinkronisasi Tahan Sinyal Putus (`P0`)
* **User Story:** Sebagai Siswa yang mengerjakan ujian di sekolah dengan sinyal 4G/Wi-Fi tidak stabil, saya ingin setiap jawaban saya langsung tersimpan di ponsel dan otomatis terkirim saat sinyal kembali agar pekerjaan saya tidak hilang.
* **Aturan Bisnis:**
  * Setiap perubahan jawaban langsung ditulis secara sinkron ke penyimpanan lokal browser (`IndexedDB`) dengan `client_seq` monotonik.
  * Klien mengirim *batch upsert* jawaban dan *heartbeat* status ke server secara periodik (setiap **10–15 detik dengan *random jitter*** untuk mencegah *thundering herd*) serta segera saat status jaringan kembali `online`.
  * Layar siswa menampilkan indikator status real-time yang jelas: `Tersinkron`, `Tersimpan di perangkat (menunggu sinyal)`, atau `Sinyal terputus`.
  * **Aturan Tenggang Waktu (*Grace Window*):** Jawaban yang tertahan akibat putus sinyal tetap diterima jika berhasil tersinkron dalam batas jendela tenggang **30–60 detik** (dapat dikonfigurasi admin/guru, default `30 detik`) setelah waktu ujian berakhir; jawaban yang masuk melewati batas tersebut ditolak secara deterministik dengan status `LATE_CUTOFF`.
* **Acceptance Criteria:**
  * Simulasi memutus koneksi jaringan selama 2 menit, menjawab 10 soal, lalu menyambungkan kembali jaringan: 100% jawaban tersinkron ke database tanpa duplikasi (idempoten) dan tanpa kehilangan data.

#### `FR-012` — Mode Pengawasan Ketat (*3-Strike Lock*) & Layar Pantau Guru (`P0`)
* **User Story:** Sebagai Guru/Pengawas, saya ingin sistem mendeteksi ketika siswa berpindah aplikasi/tab, membagi layar, atau menyalin teks, mengunci ujian setelah 3 kali pelanggaran, dan memungkinkan saya memantau serta membuka kunci dari satu layar.
* **Aturan Bisnis:**
  * **Deteksi Sisi Klien:** Menonaktifkan klik kanan, *copy-paste*, dan seleksi teks soal; memantau `visibilitychange`, kehilangan fokus jendela (`blur`), dan keluar mode layar penuh (*fullscreen exit*).
  * **Mitigasi *False Positive*:**
    * Menampilkan daftar periksa pra-ujian singkat di ponsel siswa (*"Aktifkan Mode Jangan Ganggu / Do Not Disturb agar notifikasi tidak dianggap keluar halaman"*).
    * Mencatat jumlah keluar halaman **beserta durasi keluar (detik)** (contoh: `1x · 4 dtk`), dengan *debounce* singkat (<1,5 detik opsional) untuk mencegah salah hitung ganda pada satu kejadian.
    * Tidak langsung mengumpulkan ujian pada pelanggaran ke-1 atau ke-2 (tampilkan peringatan jelas); pada pelanggaran ke-3 (atau sesuai batas), status sesi menjadi `LOCKED` dan layar siswa menunggu aksi guru.
  * **Layar Pantau Langsung:** Menampilkan ringkasan metrik (`Sedang Mengerjakan`, `Di Luar Halaman`, `Terkunci`, `Koneksi Bermasalah`, `Selesai`) yang diperbarui otomatis setiap 10 detik. Guru/Pengawas dapat menekan **`Buka Kunci`** (siswa melanjutkan dengan jawaban utuh), **`Kumpulkan Paksa`**, atau **`Reset Perangkat`** (jika HP siswa mati/ganti perangkat).
  * **Transparansi Kapabilitas:** Antarmuka guru menjelaskan secara jujur bahwa mode ketat browser berfungsi sebagai pencegah dan pemantau aktivitas halaman (bukan *OS-level kiosk* yang memblokir *Android Floating Apps*).
* **Acceptance Criteria:**
  * Setelah 3 kali berpindah tab/aplikasi, layar siswa terkunci otomatis dalam <1 detik dan muncul di daftar *"Perlu Tindakan"* pada layar pantau guru pada siklus pembaruan berikutnya.
  * Setelah guru menekan `Buka Kunci`, layar siswa otomatis terbuka kembali dalam ≤10 detik tanpa kehilangan jawaban sebelumnya.

#### `FR-013` — Orkestrasi PTS/PAS Satu Sekolah (`P1`)
* **User Story:** Sebagai Admin Sekolah, saya ingin membagi siswa ke dalam beberapa ruang dan sesi PTS/PAS, menugaskan guru pengawas per ruang, menghasilkan token per sesi, serta mencetak kartu peserta, daftar hadir, dan *Berita Acara*.
* **Aturan Bisnis:**
  * Admin membuat *Event Ujian* (mis. `PTS Ganjil 2026/2027`) → membagi ruang & jadwal sesi → menetapkan 1 atau lebih `PROCTOR` per ruang → sistem menerbitkan **Token Sesi** (6 karakter alfanumerik, dapat di-*refresh* berkala).
  * Pengawas hanya melihat siswa pada ruang yang ditugaskan, dapat membuka kunci siswa, menambah waktu darurat per siswa/ruang (dengan catatan alasan di audit log), dan menandai ketidakhadiran.
  * Sistem menyediakan cetak PDF siap pakai: **Daftar Hadir Ruang**, **Kartu Peserta (QR + Kode)**, dan **Berita Acara Pelaksanaan Ujian** berkop sekolah.
* **Acceptance Criteria:**
  * Pengawas Ruang A tidak dapat melihat atau memodifikasi peserta Ruang B.
  * *Berita Acara* PDF otomatis terisi jumlah peserta terdaftar, hadir, tidak hadir, daftar kejadian pelanggaran/kunci, dan blok tanda tangan pengawas.

#### `FR-014` — Penilaian Otomatis, Koreksi Esai Manual & Analisis Butir Soal (CTT) (`P0`)
* **User Story:** Sebagai Guru, saya ingin nilai soal objektif langsung keluar begitu ujian selesai, saya dapat memberi skor esai secara manual, dan sistem otomatis menghitung *Analisis Butir Soal* serta *Daftar Remedial/Pengayaan KKTP* tanpa rumus Excel.
* **Aturan Bisnis:**
  * **Penilaian Otomatis:** PG, Isian Singkat, dan Menjodohkan dinilai otomatis secara deterministik saat pengumpulan. Soal Esai berstatus `Perlu Dinilai Guru` hingga guru memasukkan skor akhir.
  * **Perhitungan Psikometri (Classical Test Theory — 100% Deterministik, 0 Biaya AI):**
    * **Tingkat Kesukaran ($P$):** Proporsi siswa menjawab benar (`Sukar < 0,30`, `Sedang 0,30–0,70`, `Mudah > 0,70`).
    * **Daya Beda ($D$):** Selisih proporsi benar kelompok atas 27% dan bawah 27% (`Baik ≥ 0,30`, `Cukup 0,20–0,29`, `Revisi/Buruk < 0,20`).
    * **Efektivitas Pengecoh (*Distractor*):** Distribusi persentase pemilihan tiap opsi A/B/C/D/E (pengecoh efektif jika dipilih ≥5% peserta).
    * **Reliabilitas Tes:** KR-20 (untuk dikotomi PG) atau Cronbach's Alpha (untuk campuran/polikotomi), dengan predikat (`Sangat Tinggi`, `Tinggi`, `Cukup`, `Rendah`).
    * **Rekomendasi Otomatis per Butir:** `Layak Dipakai Lagi`, `Perbaiki`, atau `Ganti`.
    * **Penjaga Statistik (*Guardrail*):** Jika jumlah peserta $N < 15$, sistem tetap menampilkan hasil tanpa *division-by-zero* disertai catatan peringatan *"Ukuran sampel kecil ($N < 15$); interpretasi daya beda dan reliabilitas bersifat indikatif"*.
  * **Pengelompokan KKTP:** Otomatis memisahkan siswa `Tuntas (≥ KKTP)` (daftar pengayaan) dan `Belum Tuntas (< KKTP)` beserta daftar **topik/materi yang belum dikuasai** tiap siswa.
  * **Ekspor:** PDF laporan analisis berkop sekolah + tanda tangan, serta Excel (`.xlsx`) rekap nilai mentah dan detail per butir.
* **Acceptance Criteria:**
  * Seluruh perhitungan $P$, $D$, pengecoh, dan KR-20/Alpha terverifikasi akurat dengan toleransi $\le 0,001$ terhadap dataset uji acuan pada *unit test* (`TEST-001`).

#### `FR-015` — Buku Nilai, Presensi Ringan & Ekspor Excel Format e-Rapor (`P1`)
* **User Story:** Sebagai Guru, saya ingin menarik nilai ujian online langsung ke Buku Nilai, mencatat presensi harian kelas, lalu mengekspor rekap nilai ke format Excel yang kompatibel dengan impor **e-Rapor** agar tidak perlu mengetik ulang nilai.
* **Aturan Bisnis:**
  * Buku Nilai per Kelas × Mapel × Semester memiliki kolom penilaian (`Harian`, `Tugas`, `Sumatif/PTS`, `PAS`, dan `Nilai Akhir` tertimbang) serta tombol **`Ambil dari Ujian Online`**.
  * Presensi ringan per pertemuan kelas (`Hadir / Sakit / Izin / Alpa`) dengan rekap persentase kehadiran per semester.
  * Ekspor Excel menyediakan 2 format: (1) **Rekap Buku Nilai Lengkap**, dan (2) **Template Kompatibel Impor e-Rapor** (struktur kolom bersih: NIS/Nama, Nilai Akhir, Capaian Kompetensi/Deskripsi Otomatis berbasis topik tuntas & belum tuntas).
* **Acceptance Criteria:**
  * Menekan `Ambil dari Ujian Online` mengisi nilai seluruh siswa yang cocok dalam <2 detik tanpa menimpa kolom lain yang sudah diisi manual (kecuali dikonfirmasi).

---

### Pilar 4: 3 Mode Permainan Kelas (`P1`)

#### `FR-016` — 3 Mode Permainan Kelas Dual-Screen & Mode Tanpa Proyektor (`P1`)
* **User Story:** Sebagai Guru, saya ingin mengubah soal dari Bank Soal menjadi permainan kelas interaktif yang dimainkan siswa lewat ponsel (atau langsung di 1 layar jika tidak ada proyektor) untuk meningkatkan keterlibatan belajar.
* **Aturan Bisnis:**
  * Menggunakan soal Pilihan Ganda dari Bank Soal yang sudah ada (tanpa input ulang) dan akses siswa via QR/Kode (tanpa akun).
  * **3 Mode Resmi MVP** (seluruh nama bebas benturan merek):
    1. **Kuis Serentak:** Mendukung mode **Live Kelas** (proyektor menampilkan soal/papan skor, siswa menjawab di HP) DAN mode **PR / Mandiri (*Tanpa Proyektor*)** di mana siswa mengerjakan dari tautan dengan batas waktu tertentu.
    2. **Tarik Tambang Tim:** Kelas dibagi otomatis menjadi 2 tim; jawaban benar membuka tombol tarik (*tap*); kekuatan tarikan **dirata-rata per anggota tim** agar tim dengan jumlah lebih sedikit tetap adil. Mendukung **Mode Layar Terbagi** (tanpa HP siswa, perwakilan tim menekan di laptop/layar kelas).
    3. **Tantangan Kelas (Kooperatif):** Seluruh kelas bekerja sama menjawab soal untuk menyelesaikan target/mengalahkan bos (*HP target menyesuaikan jumlah siswa*), menghindari kekacauan mekanik saling mencuri poin.
  * Sinkronisasi *real-time* menggunakan **Supabase Realtime** dengan kanal ber-namespace `lokaajar:game:{sessionId}` (maks. 40–60 peserta per ruang game pada MVP).
  * Setelah game selesai, guru melihat ringkasan soal yang paling banyak dijawab salah untuk langsung dibahas di kelas.
* **Acceptance Criteria:**
  * Guru dapat meluncurkan sesi game dari paket Bank Soal dalam ≤3 klik.
  * Perubahan skor/posisi tali/HP target tersinkron antara layar host dan ponsel siswa dengan latensi median <500 ms pada jaringan stabil.

---

## 4. Kebutuhan Non-Fungsional (`NFR-XXX`)

| ID | Kategori | Spesifikasi Target | Lintas Referensi |
| :--- | :--- | :--- | :--- |
| **`NFR-001`** | **Performa Halaman Siswa** | Muat awal layar ujian mobile (`LCP`) ≤2,5 detik pada simulasi jaringan 4G lambat / 3G cepat; ukuran bundel JS halaman runner ujian dijaga minimal. | `DESIGN.md`, `TESTING_STRATEGY.md` |
| **`NFR-002`** | **Konkurensi & Ketahanan Ujian** | Mendukung minimal 60–500 peserta ujian serentak sesuai tier (teruji *load test* minimal 500 simulasi *heartbeat* serentak) tanpa kelelahan koneksi database (via Supavisor Pooling + HTTP batching ber-jitter). | `ARCHITECTURE.md`, `TESTING_STRATEGY.md` |
| **`NFR-003`** | **Integritas Data Offline** | 0% kehilangan jawaban tersimpan secara lokal pada pemutusan koneksi selama sesi berlangsung hingga batas jendela tenggang (*grace window*). | `API_CONTRACTS.md`, `TEST-004` |
| **`NFR-004`** | **Koeksistensi Database Supabase** | 100% tabel, tipe enum, fungsi, dan tabel migrasi LokaAjar terisolasi di dalam skema PostgreSQL `lokaajar` (dapat dikonfigurasi via env); **nol modifikasi** pada skema `public` atau `auth` bawaan proyek lain. | `DATABASE_SCHEMA.md`, `CI_CD_DEPLOYMENT.md` |
| **`NFR-005`** | **Keamanan & Privasi (UU PDP / PP 33/2026)** | Isolasi ketat antar sekolah via PostgreSQL RLS + validasi server; 0 PII siswa dikirim ke penyedia LLM; *PII redaction* pada log & Sentry; tersedia ekspor & penghapusan data per tenant. | `SECURITY_PRIVACY.md` |
| **`NFR-006`** | **Aksesibilitas (WCAG 2.1 AA)** | Rasio kontras minimal 4,5:1 pada Light Mode maupun Dark Mode (tanpa teks merah berkontras rendah), navigasi keyboard lengkap pada layar guru, dan target sentuh minimal `44×44 px` pada layar ujian siswa. | `DESIGN.md` |
| **`NFR-007`** | **Keandalan AI & Kontrol Biaya** | *Timeout* panggilan LLM terkontrol dengan *graceful error* + *rollback* kuota otomatis; lapisan adapter AI bersifat *provider-agnostic* agar mudah berpindah model tanpa ubah kode fitur. | `ARCHITECTURE.md` |
| **`NFR-008`** | **Observabilitas & Kesiapan Produksi** | Tersedia endpoint `/api/health` (membedakan *liveness* aplikasi vs *readiness* koneksi skema `lokaajar` Supabase), log terstruktur JSON dengan `request_id`, serta 8 *CI quality gates* pada branch `main`. | `PRODUCTION_READINESS.md`, `CI_CD_DEPLOYMENT.md` |

---

## 5. Fitur yang Eksplisit Ditunda (*Out of Scope* MVP)

Sesuai `PROJECT_BRIEF.md`, fitur-fitur berikut **tidak boleh** diimplementasikan pada Phase 1 MVP:
* **Phase 2 (`P2`):** Mode PAUD/TK non-AI & tautan refleksi orang tua, Simulasi TOEFL ITP (audio Listening AI), Saran Penilaian Esai AI (tunggal & pemeriksa kedua), integrasi produksi SIPLah/PKP, dan *Android companion kiosk wrapper*.
* **Phase 3 / Cut (`P3`):** Hub Video Pembelajaran, Jurnal 7 Kebiasaan Anak Indonesia Hebat, TTS "Bacakan" & font disleksia, sisa 13 game arcade/fisika, serta **Tanya AI di Kelas (Avatar Suara)**.

---

## 6. Kriteria Keberhasilan MVP (*MVP Success Criteria*)

1. **Alur Ujian End-to-End Andal:** Sesi ujian simulasi dengan putus-sambung sinyal + 3-strike lock + buka kunci pengawas berjalan tanpa kehilangan jawaban dan menghasilkan laporan Analisis Butir Soal (CTT) + PDF remedial KKTP secara otomatis.
2. **Alur Administrasi Terhubung:** Guru dapat membuat 1 set dokumen Permendikdasmen 13/2025 (Prota/RPM/LKPD), mengunduhnya dalam `.docx` dan `.pdf` berkop sekolah, lalu mengekspor Buku Nilai ke Excel format e-Rapor.
3. **Koeksistensi Aman di Supabase:** Migrasi, *seeding*, dan pengujian otomatis berjalan penuh pada skema `lokaajar` tanpa menyentuh tabel atau data milik proyek lain di instance Supabase yang sama.
4. **Kesiapan Produksi Terverifikasi:** Seluruh *quality gates* (Gitleaks, lint, type-check, unit CTT, integrasi RLS, E2E Playwright, dan production build) lulus 100%.