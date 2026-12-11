# LokaAjar — Blueprint Redesign UI/UX Menyeluruh (111 Layar)

**Status:** `APPROVED` (Mengunci **PDR-003: Editorial Academic Clarity** sesuai keputusan pemilik proyek — mengesampingkan `PDR-006` *Enterprise Mod 2*)  
**Tanggal:** 11 Desember 2026  
**Cakupan:** 12 Layar Golden Master + 99 Layar `[INHERIT]` (Total 111 View Desktop & Mobile)  
**Target Konsumen Dokumen:** AI Coding Agent (Next.js App Router, Tailwind CSS v4, `shadcn/ui`, GSAP + ScrollTrigger) & Tim Frontend

---

## 1. Jangkar Visual & Keputusan Sistem Desain

Redesign seluruh aplikasi LokaAjar dikunci pada dua **Jangkar Visual (Visual Anchors)** yang telah disetujui secara visual:

1. **Jangkar A — Staff Workspace Shell (`GM-03: Beranda Kerja`)**
   - Menetapkan identitas ruang kerja internal: kanvas **Warm Paper `#FAF9F6`**, permukaan kartu **Pure White `#FFFFFF`**, aksi/ikon/tautan **Deep Cobalt `#1E40AF`**, container tint **`#EFF6FF`**, border flat **`1px solid #DDE2EC`**, sudut tegas **`8px`** (kartu/panel) dan **`6px`** (tombol/input), **nol drop shadow** pada kartu standar, **nol warna ungu/violet**, nama sekolah utuh tanpa terpotong di topbar, dan 4 kartu pilar datar tanpa aksen `border-l-4`.
2. **Jangkar B — Public Landing Hero (`GM-01: Signal-Led Editorial Crowd Hero`)**
   - Menetapkan identitas publik yang kuat dan manusiawi: tipografi editorial terpusat (**Instrument Serif** + italic Deep Cobalt `#1E40AF` ber-highlighter `#EFF6FF` + **Plus Jakarta Sans**), beacon pusat `LA` (`#1E40AF`), busur sinyal aktif menuju ilustrasi garis hitam-putih (*editorial ink*) guru dan siswa Indonesia, serta *floating signal callouts* yang memperlihatkan 4 nilai inti LokaAjar dalam 3 detik — digerakkan oleh **GSAP + Parallax** di desktop dan **Single-Spotlight Stage** di mobile.

### Aturan Larangan Mutlak & Disiplin Scope (`AGENTS.md §5`, `PRD.md §5`)
- **Larangan Visual:** Dilarang keras memakai sidebar vertikal hijau tua, bilah CTA kuning mengambang, tombol WhatsApp melayang, gradien dekoratif mencolok, warna aksen ungu/violet, atau drop shadow tebal pada kartu konten.
- **Larangan Scope Phase 1 MVP:** Dilarang memunculkan teks atau fitur `PAUD / TK` (termasuk di subjudul Paket Hemat & dropdown Jenjang), `TOEFL ITP`, `Jelajah Ilmu`, Saran Penilaian Esai AI, Avatar Suara (*Tanya AI di Kelas*), Hub Video, Jurnal 7 KAIH, TTS "Bacakan", atau game di luar 3 mode resmi (`Kuis Serentak`, `Tarik Tambang Tim`, `Tantangan Kelas`).
- **Aksesibilitas (`NFR-006`):** Wajib lulus **WCAG 2.1 AA** (`>= 4,5:1` teks, `>= 3:1` border input/checkbox/komponen UI) di Light Mode maupun Dark Mode. Status tidak boleh hanya mengandalkan warna — wajib memadukan **ikon + warna + label teks Bahasa Indonesia**.

---

## 2. Kontrak Token Desain Global (`PDR-003` — `globals.css` & Tailwind v4)

Seluruh token *Enterprise Mod 2* (`#FDFDFF`, `#0F62FE`, `#F0F2FF`/`#6B46FF`, `rounded-2xl`, `Inter`) diganti secara global di `src/app/globals.css` dan `src/app/layout.tsx` dengan kontrak berikut:

### 2.1 Palet Warna (Light Mode & Dark Mode)

| Peran Token CSS | Light Mode (Default / Proyektor / Cetak) | Dark Mode (Kontras Tinggi) | Rasio / Penggunaan |
| :--- | :--- | :--- | :--- |
| `--background` (Canvas) | `#FAF9F6` *(Warm Paper)* | `#0F141E` | Latar utama seluruh halaman. |
| `--card` / `--popover` | `#FFFFFF` *(Pure White)* | `#171F2E` | Kartu kerja, tabel, dialog, topbar. |
| `--muted` (Surface Subtle) | `#F1F3F7` | `#1F293B` | Baris tabel zebra, header tabel, box info. |
| `--border` / `--input` | `#DDE2EC` | `#2D3A50` | Garis pemisah struktural `1px` & border input (`#94A3B8` pada checkbox agar `>= 3:1`). |
| `--foreground` | `#111827` | `#F3F5F9` | Judul, isi soal, nilai utama (`> 15:1`). |
| `--muted-foreground` | `#4B5565` | `#A7B4C9` | Metadata, label form, subtitle (`> 7:1`). |
| `--primary` | `#1E40AF` *(Deep Cobalt)* | `#60A5FA` | Tombol utama, tab aktif, tautan, ikon pilar, beacon `LA`. |
| `--primary-hover` | `#1E3A8A` | `#93C5FD` | Hover tombol utama. |
| `--primary-foreground` | `#FFFFFF` (`8,59:1` PASS) | `#0F141E` (`7,4:1` PASS) | Teks di atas tombol primer. |
| `--primary-tint` / `--accent` | `#EFF6FF` (Fg: `#1E40AF`) | `#172554` (Fg: `#93C5FD`) | Pill AI (`340/500 AI`), tag `RPM`, kotak ikon, opsi terpilih (`> 7,5:1` PASS). |
| `--success` | `#047857` (Bg: `#ECFDF5`) | `#34D399` (Bg: `#064E3B`) | `Tersinkron`, `Aktif`, Tuntas KKTP, benar. |
| `--warning` | `#B45309` (Bg: `#FFFBEB`) | `#FBBF24` (Bg: `#78350F`) | `Offline Save`, Draft AI, `Perbaiki`, peringatan 1–2. |
| `--danger` | `#B91C1C` (Bg: `#FEF2F2`) | `#FCA5A5` (Bg: `#7F1D1D`, Fg: `#FEE2E2`) | `3-Strike Lock`, `Terkunci`, `Ganti`, belum tuntas. |
| `--info` | `#0369A1` (Bg: `#F0F9FF`) | `#38BDF8` (Bg: `#0C4A6E`) | Info sistem, Pustaka Bersama, catatan $N<15$. |

### 2.2 Tipografi, Spasi, Radius & Elevasi

| Aspek | Standar Wajib (`PDR-003`) | Implementasi CSS / Komponen |
| :--- | :--- | :--- |
| **Font UI & Soal** | `Plus Jakarta Sans` (fallback: `Inter`, sans-serif) | `--font-sans` via `next/font/google` (weight 400, 500, 600, 700). |
| **Font Editorial & Kop** | `Instrument Serif` (regular & italic) | `--font-serif` khusus headline Hero Landing Page & judul Kop Surat A4. |
| **Font Kode & Token** | `JetBrains Mono` | `--font-mono` khusus Kode Sesi (`HE74KSTJ`), Token (`MACTQX`), Kode Gabung (`LOKA-8421`). |
| **Angka Tabular** | `font-variant-numeric: tabular-nums` | Wajib aktif pada timer ujian, skor, persentase KKTP, statistik CTT ($P, D, \alpha$), kuota AI, presensi, dan harga (`Rp990.000/tahun`). |
| **Skala Radius** | `6px` tombol/input/segmen; `8px` kartu/panel/modal; `9999px` khusus status pill kecil | Hapus seluruh `rounded-2xl` pada kartu utama dan pill pada segmented control `Format Dokumen`. |
| **Elevasi** | Flat `1px solid #DDE2EC` pada seluruh kartu & kontainer standar | `shadow-none` untuk kartu standar. Bayangan halus (`shadow-sm` / `shadow-md`) **hanya** untuk dropdown, popover, modal, dan *floating callout* hero. |
| **Grid & Lebar** | Kelipatan `4px` (`8, 12, 16, 24, 32px`); `max-w-[1280px]` | `w-full` fluid khusus `SCR-08` (Proctor Live) dan `SCR-10` (Buku Nilai). |

---

## 3. Deep Dive: Redesign Landing Page (`GM-01` Desktop & `GM-09` Mobile) dengan GSAP + Parallax

Halaman publik (`src/app/(public)/page.tsx`) direimaginasi total mengikuti **Jangkar B** agar langsung mengikat perhatian kepala sekolah, wakasek kurikulum, dan guru dalam 3 detik pertama.

### 3.1 Struktur Visual Hero Desktop (`>= 1024px`, `min-h-[820px] max-h-[960px]`)

1. **Minimal Topbar (`64px`, transparan di atas Warm Paper `#FAF9F6`, berubah `#FFFFFF` + `1px #DDE2EC` saat scroll):**
   - Kiri: Monogram kotak `#1E40AF` `LA` + wordmark bold `LokaAjar`.
   - Tengah: 4 tautan bersih (`Fitur`, `Perbandingan`, `Harga Sekolah`, `Tanya Jawab`).
   - Kanan: Tautan `Masuk` + tombol solid `#1E40AF` (`6px` radius) `Uji Coba 30 Hari`.
2. **Blok Tipografi Editorial Terpusat (Paruh Atas):**
   - **Kicker:** Titik Deep Cobalt `6px` + teks uppercase ringkas `MENDUKUNG PERMENDIKDASMEN NO. 13 TAHUN 2025` (`12px`, SemiBold, tracking `0.12em`, `#1E40AF`).
   - **Headline (`Instrument Serif`, `clamp(48px, 5.2vw, 76px)`, `line-height: 1.06`, `#111827`):**
     - Baris 1: `Ujian anti-curang & administrasi guru`
     - Baris 2: `dalam ` + *`satu ruang kerja.`* (italic `#1E40AF` dengan elemen `::after` highlighter `#EFF6FF` setinggi `0.32em` di belakang teks yang ter-sweep horizontal saat sinyal aktif).
   - **Lead Copy (`Plus Jakarta Sans`, `17px`, `max-w-[660px]`, `#4B5565`):**
     - *"Susun Prota hingga RPM terhubung, jalankan CBT ponsel tahan sinyal putus, analisis butir soal CTT otomatis, dan ekspor langsung ke e-Rapor."*
   - **CTA Cluster (`gap-3`, tinggi `48px`, radius `6px`):**
     - Primer (`#1E40AF`): `Ajukan Uji Coba Gratis 30 Hari`
     - Sekunder (`#FFFFFF`, `1px #DDE2EC`): `Lihat Cara Kerjanya →`
3. **Central Product Beacon & Live AI Compose Pill:**
   - Kotak beacon `60×60px` (`rounded-xl`, `#1E40AF`) dengan monogram `LA` putih dan cincin halo tipis konsentris (`#DDE2EC` + `#EFF6FF`) tepat di sumbu tengah bawah tombol CTA.
   - Tepat di bawah beacon: pill status `AI · Draft-First | Menyusun RPM Fotosintesis & LKPD...` (`#FFFFFF`, `1px #DDE2EC`, tag `#EFF6FF`/`#1E40AF`) yang mengetik bergantian mengikuti skenario aktif.
4. **3-Layer Illustrated Crowd & Live Signal Beams (42% Bawah Viewport):**
   - Menggunakan aset vektor SVG garis hitam-putih bergaya *editorial ink* (ringan `< 8 KB` per karakter, inline/sprite SVG atau WebP transparan) yang menggambarkan **guru Indonesia (berhijab membawa clipboard, guru batik membawa buku) dan siswa berseragam memegang ponsel/tas**.
   - **Layer 0 — Far Crowd (8–10 karakter latar):** `opacity: 0.30`, skala `0.80`, melayang paling pelan.
   - **Layer 1 — Mid Crowd (6–8 karakter tengah):** `opacity: 0.55`, skala `0.90`, arah jalan berlawanan halus.
   - **Layer 2 — 4 Foreground Spotlight Characters (tajam `100%` ink contrast):**
     1. **Kiri Jauh (Guru Berhijab):** Tag Emerald `RPM 13/2025` — *"Prota hingga LKPD siap cetak PDF berkop"*
     2. **Kiri Tengah (Siswa dengan Ponsel):** Tag Emerald `Tersinkron` — *"Soal 18/30 · Jawaban aman walau sinyal putus"*
     3. **Kanan Tengah (Siswa dengan Ponsel):** Tag Amber `3-Strike Lock` — *"Keluar halaman 3x · Pengawas langsung tahu"*
     4. **Kanan Jauh (Guru Batik):** Tag Cobalt `#EFF6FF`/`#1E40AF` `CTT & e-Rapor` — *"Analisis butir P/D & remedial KKTP otomatis"*
   - **Busur Sinyal (SVG `<path>` di atas lapisan karakter):** Kurva Bezier kuadratik `#1E40AF` (garis putus-putus saat membidik, berubah solid saat terkoneksi) memancar dari beacon `LA` ke lingkaran target + centang Emerald di dekat masing-masing 4 karakter.

### 3.2 Arsitektur Animasi GSAP & Parallax (Desktop)

Pasang `gsap` (core + `ScrollTrigger`) di komponen klien terisolasi `src/components/landing/LokaAjarSignalHero.tsx` (hanya dimuat di route `(public)`, **tidak** masuk bundel `(student)` agar `NFR-001` terjaga).

| Mekanisme GSAP | Target Elemen | Konfigurasi & Parameter Disarankan |
| :--- | :--- | :--- |
| **Lifecycle Safe** | Root Hero ref | Wajib dibungkus `gsap.context(() => { ... }, heroRef)` + `return () => ctx.revert()` di `useEffect`. |
| **1. Entrance Timeline** | Kicker, kata-kata `h1`, lead, CTA, beacon `LA`, 3 layer crowd | `gsap.timeline({ defaults: { ease: "power3.out" } })`: kata `h1` muncul stagger `0.06s` (`y: 22 -> 0`, `opacity: 0 -> 1`); beacon pop `scale: 0.7 -> 1` (`ease: "back.out(1.7)"`); crowd naik berurutan per layer (`Layer 2` → `Layer 1` → `Layer 0`). |
| **2. Scroll-Linked Parallax** | 3 Depth Layer Crowd + Beacon + Callouts | `ScrollTrigger` (`trigger: heroRef`, `start: "top top"`, `end: "bottom top"`, `scrub: 0.6`): `Layer 0` `y: -18px`, `Layer 1` `y: -44px`, `Layer 2` `y: -78px`, `Beacon` `y: -26px`, `Callouts` `y: -58px`. Hanya menganimasikan `transform` (`y`) agar 100% GPU-composited. |
| **3. Subtle Pointer Parallax** | 3 Depth Layer Crowd (Desktop `pointer: fine` only) | Gunakan `gsap.quickTo(layer, "x", { duration: 0.65, ease: "power3.out" })` saat `pointermove`: pergeseran horizontal proporsional kedalaman (`Layer 0: ±6px`, `Layer 1: ±14px`, `Layer 2: ±24px`). Nonaktifkan otomatis di layar sentuh. |
| **4. Ambient Crowd Drift** | Karakter latar & tengah | Gerak vertikal *breathing/walking bob* sangat halus (`y: ±3px`, `duration: 2.6–3.8s`, `yoyo: true`, `repeat: -1`, `ease: "sine.inOut"`), staggered acak per karakter agar terasa hidup tanpa mengganggu keterbacaan teks. |
| **5. Signal Arc & Callout Loop** | SVG `<path>`, target ring, 4 speech-pill, compose pill | Timeline berulang (`repeat: -1`, `repeatDelay: 0.8`): gambar garis sinyal via `strokeDashoffset` (`duration: 0.75s`) → denyut beacon `scale: 1.08` → munculkan/tekankan callout (`scale: 0.94 -> 1`, border highlight `#1E40AF`) → sweep highlighter di balik *"satu ruang kerja."* → berpindah halus ke karakter berikutnya. |
| **6. Reduced Motion & SSR** | Seluruh animasi | `gsap.matchMedia()` dengan `"(prefers-reduced-motion: reduce)"`: hentikan semua tween/parallax dan tampilkan frame final statis yang utuh (4 callout + 4 busur sinyal + karakter tajam langsung terlihat). |

### 3.3 Adaptasi Landing Page untuk Mobile View (`GM-09`, `360px–639px`)

Memaksakan 4 *floating callout* + 20 karakter ke layar `390px` akan menyebabkan teks bertabrakan, objek terlalu kecil, dan *frame drop* di ponsel Android kelas menengah. Mobile View menggunakan strategi **Single-Spotlight Editorial Stage** yang mempertahankan daya pikat cerita sambil menjaga `LCP <= 2,5 dtk`:

1. **Topbar Mobile (`56px`):** Logo `LA LokaAjar` di kiri; tombol `Coba Gratis` (`#1E40AF`, tinggi `40px` di bar) dan ikon menu hamburger (`44×44px`) di kanan.
2. **Hero Copy & CTA Full-Width:**
   - Kicker ringkas 1 baris (`PERMENDIKDASMEN NO. 13 TAHUN 2025`).
   - Headline `Instrument Serif` `34px–38px` (`line-height: 1.12`) rata tengah dengan *`satu ruang kerja.`* tetap italic `#1E40AF` + highlighter `#EFF6FF`.
   - Lead copy singkat (maks. 3 baris, `15px`, `#4B5565`).
   - **2 tombol CTA bertumpuk penuh (`width: 100%`, tinggi minimal `48px`, `gap: 10px`):** `Ajukan Uji Coba Gratis 30 Hari` (`#1E40AF`) dan `Lihat Cara Kerjanya →` (`#FFFFFF`, `1px #DDE2EC`).
3. **Single-Spotlight Interactive Stage (Paruh Bawah Fold Mobile):**
   - **Beacon `LA` (`48×48px`)** di tengah atas panggung.
   - **1 Busur Sinyal Vertikal/Melengkung `#1E40AF`** (SVG ringan) menghubungkan beacon ke **1 Kartu Callout Aktif** (`width: 100%`, `max-w-[330px]`, `#FFFFFF`, `1px #DDE2EC`, `8px` radius) tepat di atas 1 karakter spotlight utama.
   - **Auto-Cycle + Tap Control:** Setiap `3,8 detik`, GSAP melakukan transisi silang halus (`y: 8 -> 0`, `opacity: 0 -> 1`) menukar 4 skenario (`RPM 13/2025` → `Tersinkron` → `3-Strike Lock` → `CTT & e-Rapor`) bersamaan dengan karakter fokus di bawahnya. Sediakan **4 indikator dot/pil kecil interaktif** (`44px` hit-area) agar calon pelanggan bisa men-tap langsung skenario yang ingin dilihat.
   - **2-Layer Lightweight Crowd (hanya 6–7 karakter SVG, nol `filter: blur()`):** 1 karakter spotlight di tengah-depan (skala `1.0`, `opacity: 1`) diapit 2–3 karakter latar di kiri & kanan (`opacity: 0.32`, skala `0.84`) yang terpotong rapi di tepi layar.
   - **Mobile Parallax (Scroll-Only, Zero Pointermove):** Dikonfigurasi via `gsap.matchMedia("(max-width: 767px)")`: hanya memakai `ScrollTrigger` ringan pada properti `y` (`Layer latar: -12px`, `Karakter spotlight: -28px`, `Beacon: -8px`), tanpa animasi blur atau kanvas berat, sehingga tetap mulus `60fps` di HP RAM 3–4 GB.

### 3.4 Bagian Below-the-Fold Landing Page (`landing_home_full` Desktop & Mobile)
- **Trust Strip 4 Kartu Flat (`#FFFFFF`, `1px #DDE2EC`, `8px` radius):** `Tanpa Instalasi Siswa`, `Offline Auto-Save`, `Analisis CTT & e-Rapor`, `Tanpa Tagihan Otomatis`. Di mobile: grid `1 kolom` atau `2×2` lega tanpa teks terpotong.
- **Alur 4 Pilar & Perbandingan:** Gunakan tab/kartu flat `PDR-003` dengan cuplikan UI ber-token Deep Cobalt `#1E40AF` (mengganti semua screenshot lama yang masih beraksen ungu).
- **Paket Harga Sekolah (`FR-005`):** 4 kolom (`Uji Coba Gratis`, `Hemat Rp990.000/thn`, `Standar Rp1.990.000/thn`, `Sekolah Besar Rp3.490.000/thn`), seluruh nominal memakai `tabular-nums` dan **dipastikan bebas teks `"PAUD / TK"`**.

---

## 4. Spesifikasi Redesign 12 Golden Masters (`GM-01` s.d. `GM-12`)

Setiap layar di bawah ini mewarisi token **Bagian 2** dan memperbaiki seluruh temuan audit visual sebelumnya.

### Desktop (8 Layar)

| ID & Layar | Peran / Pola | Spesifikasi Perubahan Wajib (`PDR-003`) |
| :--- | :--- | :--- |
| **`GM-01`** `desktop/landing_home_fold.png` | Public Landing Hero | Terapkan penuh **Bagian 3** (*Signal-Led Editorial Crowd Hero* + GSAP + 3-Layer Parallax + 4 Callout + nol `"PAUD / TK"`). |
| **`GM-02`** `desktop/auth_masuk_full.png` | Auth (`SCR-01`) | Kanvas `#FAF9F6`; kartu split `#FFFFFF` flat `1px #DDE2EC` radius `8px` (nol shadow); panel kiri `#F1F3F7` dengan peta titik Nusantara `#1E40AF` yang diseimbangkan vertikalnya; input & tombol seragam radius `6px`; CTA `Masuk ke Ruang Kerja` `#1E40AF`; kontras placeholder `>= 4,5:1`. |
| **`GM-03`** `desktop/beranda_overview_full.png` | Staff Shell & Beranda (`SCR-02`) | **Mengacu penuh pada Jangkar A:** Topbar `#FFFFFF` `1px #DDE2EC` tanpa clipping nama sekolah (`truncate` rapi); 4 tab pilar horizontal bersih (tab hanya aktif saat berada di pilarnya, bukan di Beranda); pill AI `#EFF6FF`/`#1E40AF`; 4 kartu pilar datar **tanpa `border-l-4`**; 3 kartu kiri & 1 kartu kanan flat `1px #DDE2EC` tanpa shadow; `tabular-nums` pada kuota & monospace pada kode sesi. |
| **`GM-04`** `desktop/kurikulum-dokumen_rpm_full.png` | Editor Kurikulum (`SCR-04`) | Kanvas `#FAF9F6`; susun dropdown `Mata Pelajaran` & `Jenjang & Fase` menjadi **1 kolom penuh** di panel kiri agar nol clipping; ubah segmented control `Format Dokumen` (`RPM`) dari pill `9999px` menjadi radius `6px`; perjelas border checkbox *Penyesuaian Kondisi Kelas* (`>= 3:1`); ubah badge `Total: 20 JP` & `Sisa AI` ke `#EFF6FF`/`#1E40AF`; pertahankan banner kuning wajib *"Hasil AI adalah draf awal..."*. |
| **`GM-05`** `desktop/bank-soal_list_full.png` | Data Table / CRUD (`SCR-06`) | Kanvas `#FAF9F6`; hapus drop shadow pada kartu paket aktif atas dan satukan ritme jarak `16px` antar filter & tabel; tombol `+ Buat Soal Manual` & outline `Buat dengan AI` memakai `#1E40AF` radius `6px`; ubah tag mapel ungu → `#EFF6FF`/`#1E40AF`; perkuat border checkbox tabel (`>= 3:1`); rata kanan/tengah kolom `Bobot` dengan `tabular-nums`. |
| **`GM-06`** `desktop/analisis_ctt_full.png` | Analisis & Metrik (`SCR-09`) | Kanvas `#FAF9F6`; 4 kartu KPI flat `1px #DDE2EC` tanpa shadow; **perbaiki KPI ke-4 (*Kualitas Butir Soal*)** dari kalimat padat menjadi 3 angka semantik besar sejajar (`0` Emerald, `2` Amber, `0` Crimson) dengan sub-label ringkas agar setara secara visual dengan 3 KPI lainnya; kunci `tabular-nums` pada $P$, $D$, KR-20, dan sebaran opsi; pastikan pill Amber `#B45309` pada `#FFFBEB` tajam di proyektor 720p. |
| **`GM-07`** `desktop/pengaturan_identitas_full.png` | Pengaturan & Form (`SCR-03`) | Kanvas `#FAF9F6`; kartu form kiri & pratinjau kanan flat `1px #DDE2EC` tanpa shadow; bungkus pratinjau kop surat A4 (`Instrument Serif` untuk nama instansi) dalam bingkai alas `#F1F3F7` berasio A4 agar kontras sebagai simulasi cetak; pakai `JetBrains Mono` pada `LOKA-8421`; pastikan jenjang hanya SD/MI, SMP/MTs, SMA/MA, SMK/MAK, Kursus/Bimbel (nol PAUD/TK); perjelas border checkbox & kontras placeholder. |
| **`GM-08`** `desktop/proctor-pantau_live_full.png` | Fullscreen Monitor (`SCR-08`) | Layout fluid `100%` (tanpa topbar staff, padding tepi `24px`) di atas `#FAF9F6`; ubah tab aktif & badge `Kode` dari ungu → `#EFF6FF`/`#1E40AF`; tampilkan **panel `"Perlu Tindakan"`** saat ada siswa berstatus `Terkunci` (tombol satu klik `Buka Kunci`, `Kumpulkan Paksa`, `Reset Perangkat`); `tabular-nums` pada 5 kartu KPI, jam pembaruan 10 dtk, dan `Pelanggaran & Keluar`; `JetBrains Mono` pada Kode & Token. |

### Mobile (4 Layar)

| ID & Layar | Peran / Pola | Spesifikasi Perubahan Wajib (`PDR-003`) |
| :--- | :--- | :--- |
| **`GM-09`** `mobile/landing_home_fold.png` | Public Mobile | Terapkan penuh **Bagian 3.3** (*Single-Spotlight Editorial Stage* + 2 CTA full-width tinggi `>= 48px` + 2-layer lightweight crowd + scroll parallax ringan). |
| **`GM-10`** `mobile/beranda_overview_fold.png` | Staff Mobile | Kanvas `#FAF9F6`; hapus `border-l-4` pada 4 kartu pilar dan hapus shadow kartu bawah; ubah pill AI & ikon ke `#EFF6FF`/`#1E40AF`; beri `whitespace-nowrap` pada badge `1 Ujian Aktif` agar tidak terlipat 2 baris; ubah tautan cepat (`Bank Soal`, `PTS/PAS`, `Kelola Ujian Kelas`) menjadi chip/tombol minimal tinggi `44px–48px`; rapikan jarak tombol ikon topbar (`>= 44×44px`). |
| **`GM-11`** `mobile/student-exam_active_full.png` | Student Zero-Chrome Exam (`SCR-13`) | **Pangkas header dari ~`90px` (2 baris) menjadi 1 baris ringkas `48px–52px`** (indikator status + `0/3` ringkas di kiri, timer `45:00` `tabular-nums` + tombol peta soal `44×44px` di kanan); kanvas `#FAF9F6` agar kartu soal & opsi `#FFFFFF` (`1px #DDE2EC`) terpisah jelas; pertahankan 1 soal/viewport + opsi A–D tinggi `>= 48px` + gap `12px` + state terpilih `#EFF6FF` border `2px #1E40AF`; sticky bottom bar (`← Sebelumnya`, `Ragu-ragu`, `Berikutnya →` `#1E40AF`) tinggi `>= 48px` + *safe-area-inset-bottom*. |
| **`GM-12`** `mobile/student-game_controller_full.png` | Student Game Controller (`SCR-13`) | **Perombakan ergonomi zona jempol:** hapus duplikasi label `"Kuis Serentak"` dan buat 1 baris header `48px` (nama peserta + `0 Poin` `tabular-nums` + `● Langsung`); letakkan kartu soal ringkas di paruh atas dan **perbesar 4 tombol jawaban grid 2×2 memenuhi paruh bawah layar (tinggi `>= 108px–124px` per tombol, gap `12px`)**; hapus warna ungu & hitam polos — gunakan 4 pasangan warna + bentuk semantik berkontras tinggi: `▲ A` Deep Cobalt (`#1E40AF`/`#EFF6FF`), `● B` Emerald (`#047857`/`#ECFDF5`), `■ C` Amber (`#B45309`/`#FFFBEB`), `◆ D` Crimson (`#B91C1C`/`#FEF2F2`). |

---

## 5. Pemetaan Lengkap 99 Layar `[INHERIT]` (Total 111 View)

Seluruh 99 layar sisa otomatis mewarisi token warna `PDR-003`, tipografi, border `1px #DDE2EC`, radius `6px`/`8px`, dan perbaikan komponen dari cluster Golden Master masing-masing. Untuk modal/drawer (`*-modal_fold`, `*-drawer_fold`, `command-palette`, `role-dropdown`), gunakan latar `#FFFFFF`, border `1px #DDE2EC`, radius `8px`, dan `shadow-md` (elevasi halus khusus overlay yang diizinkan `PDR-003`).

| Cluster Golden Master | Jml | Daftar File `[INHERIT]` (`D:` = `desktop/`, `M:` = `mobile/`) | Aturan Pewarisan Tambahan |
| :--- | :---: | :--- | :--- |
| **GM-01** `desktop/landing_home_fold` | 5 | `D:landing_home_full`, `D:kebijakan-privasi_main_fold`, `D:kebijakan-privasi_main_full`, `D:syarat-ketentuan_main_fold`, `D:syarat-ketentuan_main_full` | Halaman legal memakai tipografi editorial `max-w-[760px]` di atas `#FAF9F6` dengan kartu isi `#FFFFFF`. |
| **GM-02** `desktop/auth_masuk_full` | 2 | `D:auth_daftar_full`, `D:auth_kode_full` | Tab aktif `#1E40AF`, dropdown Jenjang bebas `"PAUD / TK"`, input kode memakai `JetBrains Mono`. |
| **GM-03** `desktop/beranda_overview_full` | 4 | `D:beranda_command-palette_fold`, `D:beranda_role-dropdown_fold`, `D:permainan_lobby_full`, `D:permainan_launcher-modal_fold` | Overlay memakai `shadow-md` + `1px #DDE2EC`; Lobby Permainan hanya menampilkan 3 mode resmi MVP. |
| **GM-04** `desktop/kurikulum-dokumen_rpm_full` | 8 | `D:kurikulum-dokumen_instrumen_full`, `D:kurikulum-dokumen_lkpd_full`, `D:kurikulum-dokumen_refleksi_full`, `D:kurikulum-dokumen_rubrik_full`, `D:kurikulum-cp_list_fold`, `D:kurikulum-cp_list_full`, `D:kurikulum-pustaka_list_full`, `D:kurikulum-pustaka_preview-modal_fold` | Seluruh sub-tab dokumen memakai banner kuning Draft AI; Pustaka Bersama pakai badge Info `#0369A1`/`#F0F9FF`. |
| **GM-05** `desktop/bank-soal_list_full` | 5 | `D:bank-soal_editor-modal_fold`, `D:bank-soal_import-modal_fold`, `D:ujian-kelas_list_full`, `D:ujian-kelas_share-modal_fold`, `D:pts-pas_list_full` | Modal impor memakai stepper 3 langkah linear (`DESIGN.md §5.4`); modal bagikan menampilkan QR + Kode monospace. |
| **GM-06** `desktop/analisis_ctt_full` | 6 | `D:analisis_kktp_full`, `D:analisis_rekap_full`, `D:nilai_buku-nilai_full`, `D:presensi_input_full`, `D:presensi_history_full`, `D:presensi_summary_full` | `nilai_buku-nilai_full` memakai layout fluid `100%` + sel angka `tabular-nums`; status H/S/I/A pakai ikon + teks. |
| **GM-07** `desktop/pengaturan_identitas_full` | 7 | `D:pengaturan_guru_full`, `D:pengaturan_kelas-siswa-daftar_full`, `D:pengaturan_kelas-siswa-impor_full`, `D:pengaturan_kelas-siswa-kelas_full`, `D:pengaturan_kelas-siswa-mapel_full`, `D:pengaturan_langganan_full`, `D:pengaturan_privasi_full` | Kartu paket di `pengaturan_langganan_full` memakai `tabular-nums` (`Rp990.000/tahun`) & tombol unduh Invoice/Kwitansi PDF. |
| **GM-08** `desktop/proctor-pantau_live_full` | 1 | `D:permainan_arena_full` | Mode layar penuh proyektor `1280×720` *zero-scroll*, font Display `28px–36px` Bold, `prefers-reduced-motion` pada Tarik Tambang & Tantangan Kelas. |
| **GM-09** `mobile/landing_home_fold` | 9 | `M:landing_home_full`, `M:landing_mobile-menu_fold`, `M:kebijakan-privasi_main_fold`, `M:kebijakan-privasi_main_full`, `M:syarat-ketentuan_main_fold`, `M:syarat-ketentuan_main_full`, `M:auth_masuk_full`, `M:auth_daftar_full`, `M:auth_kode_full` | Seluruh tombol CTA mobile `width: 100%`, tinggi `>= 48px`; mobile drawer menutupi layar bersih di atas `#FFFFFF`. |
| **GM-10** `mobile/beranda_overview_fold` | 38 | `M:beranda_overview_full`, `M:beranda_mobile-drawer_fold`, `M:kurikulum-cp_list_fold`, `M:kurikulum-cp_list_full`, `M:kurikulum-dokumen_form-pengaturan_full`, `M:kurikulum-dokumen_rpm_full`, `M:kurikulum-dokumen_lkpd_full`, `M:kurikulum-dokumen_rubrik_full`, `M:kurikulum-dokumen_instrumen_full`, `M:kurikulum-dokumen_refleksi_full`, `M:kurikulum-pustaka_list_full`, `M:kurikulum-pustaka_preview-modal_fold`, `M:bank-soal_list_full`, `M:bank-soal_editor-modal_fold`, `M:bank-soal_import-modal_fold`, `M:ujian-kelas_list_full`, `M:ujian-kelas_share-modal_fold`, `M:pts-pas_list_fold`, `M:pts-pas_list_full`, `M:analisis_ctt_full`, `M:analisis_kktp_full`, `M:analisis_rekap_full`, `M:nilai_buku-nilai_full`, `M:presensi_input_full`, `M:presensi_history_full`, `M:presensi_summary_full`, `M:pengaturan_identitas_full`, `M:pengaturan_guru_full`, `M:pengaturan_kelas-siswa-daftar_full`, `M:pengaturan_kelas-siswa-impor_full`, `M:pengaturan_kelas-siswa-kelas_full`, `M:pengaturan_kelas-siswa-mapel_full`, `M:pengaturan_langganan_full`, `M:pengaturan_privasi_full`, `M:permainan_lobby_full`, `M:permainan_launcher-modal_fold`, `M:permainan_arena_full`, `M:proctor-pantau_live_full` | Mewarisi shell mobile `GM-10` (topbar ringkas, target sentuh `>= 44px–48px`, `whitespace-nowrap` badge) + pola konten dari GM desktop masing-masing (tabel lebar dibungkus `overflow-x-auto` dengan kolom nama sticky). |
| **GM-11** `mobile/student-exam_active_full` | 11 | `M:student-exam_question-map_fold`, `M:student-exam_strike-lock_fold`, `M:student-exam-gate_lookup_full`, `M:student-exam-gate_pick-student_full`, `M:student-exam-gate_prep_full`, `D:student-exam_active_full`, `D:student-exam_question-map_fold`, `D:student-exam_strike-lock_fold`, `D:student-exam-gate_lookup_full`, `D:student-exam-gate_pick-student_full`, `D:student-exam-gate_prep_full` | `strike-lock_fold` wajib memakai panel kunci Crimson berkontras AA (`#B91C1C` Light / `#FCA5A5` di `#7F1D1D` Dark) + pesan menenangkan (`DESIGN.md §5.2`); versi desktop dibatasi `max-w-[680px]` terpusat di atas `#FAF9F6`. |
| **GM-12** `mobile/student-game_controller_full` | 3 | `M:student-game_join_full`, `D:student-game_controller_full`, `D:student-game_join_full` | Layar join memakai input kode besar `JetBrains Mono` + tombol gabung `>= 48px` `#1E40AF`; versi desktop controller dibatasi `max-w-[720px]` terpusat. |

---

## 6. Urutan Eksekusi Implementasi Kode (Untuk AI Coding Agent)

Kerjakan pada branch fitur terpisah (mis. `feat/ui-redesign-pdr003`) tanpa menyentuh skema database atau API:

1. **Fase 1 — Sinkronisasi Dokumentasi & Token Global:**
   - Perbarui `docs/DECISIONS.md` (tandai `PDR-006` sebagai `SUPERSEDED` oleh penguncian ulang `PDR-003`) dan selaraskan `docs/DESIGN.md` ke token `PDR-003`.
   - Ubah `src/app/globals.css`, `src/app/layout.tsx` (`Plus Jakarta Sans`, `Instrument Serif`, `JetBrains Mono`), dan primitif `shadcn/ui` (`Card`, `Button`, `Input`, `Badge`, `Checkbox`, `Tabs`, `Dialog`) ke palet Warm Paper `#FAF9F6`, Deep Cobalt `#1E40AF`, border `1px #DDE2EC`, radius `6px`/`8px`, dan `shadow-none` pada kartu standar.
2. **Fase 2 — Reimaginasi Landing Page + GSAP & Parallax (`GM-01`, `GM-09`):**
   - Instal `gsap` (minta persetujuan pemilik proyek terlebih dahulu sesuai `AGENTS.md §6` sebelum menambah dependensi baru).
   - Bangun `src/components/landing/LokaAjarSignalHero.tsx` dengan ilustrasi vektor SVG guru & siswa Indonesia, 3-layer parallax desktop (`ScrollTrigger` + `quickTo` pointer), SVG signal arc timeline, dan mode mobile *Single-Spotlight Interactive Stage* (`gsap.matchMedia()` + `prefers-reduced-motion`).
   - Bersihkan seluruh bagian below-the-fold (`landing_home_full`) dari aksen ungu dan verifikasi nol `"PAUD / TK"`.
3. **Fase 3 — Polish Shell Staff & 6 Layar Desktop (`GM-02` s.d. `GM-08`):**
   - Perbaiki clipping nama sekolah di `TopWorkspaceNav`, hapus `border-l-4` kartu pilar Beranda, rapikan dropdown 1-kolom & segmented radius di Editor Kurikulum, seimbangkan KPI ke-4 CTT, bingkai A4 di Pengaturan Identitas, dan pastikan panel `"Perlu Tindakan"` pada Layar Pantau Pengawas tampil tajam.
4. **Fase 4 — Ergonomi Mobile & Pengalaman Siswa Zero-Chrome (`GM-10` s.d. `GM-12`):**
   - Ringkas header `student-exam` menjadi `48px–52px` 1 baris, rombak `student-game_controller` ke grid 2×2 zona jempol (`>= 108px` tinggi + 4 kode warna/bentuk semantik), dan audit seluruh target sentuh mobile (`>= 44px–48px`).
5. **Gerbang Verifikasi Akhir (`AGENTS.md §7–§8`):**
   - Jalankan `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.
   - Verifikasi visual Light Mode & Dark Mode (WCAG 2.1 AA), `prefers-reduced-motion`, dan performa `LCP <= 2,5 dtk` pada layar `(public)` serta `(student)` di viewport `390×844` dan `1440×900`.
