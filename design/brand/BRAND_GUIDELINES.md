# LokaAjar — Panduan Identitas & Penggunaan Logo

> Panduan ringkas penggunaan logo resmi **LokaAjar** (*Gerbang LA*) sesuai sistem desain *Editorial Academic Clarity* (`docs/DESIGN.md`).

---

## 1. Konsep & Varian Logo

- **Gagasan Inti:** Huruf **L** menjadi fondasi dan tiang gerbang yang menopang huruf **A** bersudut 75° — menyatukan inisial *LokaAjar* sekaligus metafora gerbang ilmu dan pena akademis yang terstruktur.
- **Varian Resmi:**
  - **Horizontal (`lokaajar-horizontal-*`)** — lockup utama untuk bilah navigasi web (`LandingHeader`, `TopWorkspaceNav`), dokumen penawaran, dan kop surat digital.
  - **Bertumpuk / Stacked (`lokaajar-stacked-*`)** — untuk kartu profil, materi cetak vertikal, halaman masuk/registrasi, dan sertifikat/banner.
  - **Simbol Saja (`lokaajar-symbol-*`)** — untuk avatar media sosial, ikon aplikasi, stempel ringkas, dan posisi sempit.
  - **Wordmark Saja (`lokaajar-wordmark-*`)** — untuk area lebar-pendek di mana simbol sudah tampil di tempat lain.
  - **Favicon & Small Cut (`lokaajar-symbol-small.svg`, `web-icons/`)** — versi yang dioptimalkan khusus ukuran `16–24 px` dengan celah negatif yang lebih lebar agar tidak menutup pada resolusi rendah.

---

## 2. Zona Aman (*Clear Space*)

Jaga ruang kosong minimal sebesar **1 × `u`** di sekeliling logo pada keempat sisi, di mana **`u`** adalah **lebar batang vertikal huruf L pada simbol** (setara `42/256` atau ~`16,4%` dari tinggi simbol). Zona ini berskala proporsional mengikuti ukuran logo—jangan pernah meletakkan teks, garis pembatas, atau elemen lain di dalamnya.

---

## 3. Ukuran Minimum (*Minimum Size*)

| Varian | Layar Digital | Media Cetak | Catatan |
| :--- | :--- | :--- | :--- |
| **Lockup Horizontal** | Lebar `≥ 112 px` (tinggi `~36 px`) | Lebar `≥ 28 mm` | Gunakan lockup standar |
| **Lockup Bertumpuk** | Lebar `≥ 96 px` | Lebar `≥ 24 mm` | Gunakan untuk format kotak/vertikal |
| **Simbol Saja** | `≥ 24 px` (`16 px` wajib pakai `-favicon`) | `≥ 7 mm` | Di bawah `24 px`, gunakan `lokaajar-symbol-small.svg` / `favicon.svg` |

---

## 4. Palet Warna Resmi

| Nama Peran | HEX | RGB | CMYK (Estimasi Cetak) | Pantone (Approx.) | Penggunaan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Deep Cobalt** (Utama) | `#1E40AF` | `30 64 175` | `83 63 0 31` | `286 C` / `2728 C` | Simbol utama pada latar terang & ubin *app icon* |
| **Editorial Ink** (Netral Gelap) | `#111827` | `17 24 39` | `56 38 0 85` | `Black 6 C` | *Wordmark* pada latar terang & versi satu warna gelap |
| **Bright Cobalt** (Dark Mode) | `#60A5FA` | `96 165 250` | — *(Layar saja)* | — | Simbol pada latar gelap `#0F141E` / `#171F2E` |
| **Dark Ink Text** (Dark Mode) | `#F3F5F9` | `243 245 249` | — *(Layar saja)* | — | *Wordmark* pada antarmuka Dark Mode |
| **Warm Paper** (Latar Terang) | `#FAF9F6` | `250 249 246` | `0 0 2 2` | — | Latar kanvas utama UI (*Light Mode*) |
| **Pure White** (Terbalik) | `#FFFFFF` | `255 255 255` | `0 0 0 0` | — | Versi putih di atas `#1E40AF`, foto, atau latar gelap |

> **Catatan Iradiasi (Putih di Atas Gelap):** Bentuk putih di atas latar gelap tampak lebih tebal secara optik. Seluruh berkas `*-white.svg` pada `source/` telah ditipiskan ~4% (`~1,5–2 unit`) agar bobot visualnya setara dengan versi gelap di atas putih.

### Kombinasi Latar yang Disetujui
- **Warna Penuh (`*-color`):** di atas `#FFFFFF` atau `#FAF9F6` (*Warm Paper*).
- **Dark Mode (`*-dark`):** di atas `#0F141E` (*Deep Slate*) atau `#171F2E`.
- **Putih Terbalik (`*-white`):** di atas `#1E40AF` (*Deep Cobalt*), `#111827`, atau area foto yang tenang dan gelap.
- **Hitam Satu Warna (`*-black`):** untuk dokumen cetak A4 laser hitam-putih (Prota/Promes, Berita Acara PTS/PAS, Invoice/Kwitansi).

---

## 5. Tipografi Merek

- **Wordmark Logo:** Dibangun dari *custom geometric-humanist paths* (seluruh huruf sudah di-*outline* menjadi vektor `<path>`, tidak bergantung pada font sistem). **Dilarang mengetik ulang wordmark menggunakan font biasa.**
- **Tipografi Pendukung UI & Dokumen (`docs/DESIGN.md`):**
  - Antarmuka & Soal: **`Plus Jakarta Sans`** (atau fallback `Inter`, sistem sans-serif) — berlisensi *SIL Open Font License (OFL)*.
  - Angka & Statistik: Wajib aktifkan `tabular-nums` (`font-variant-numeric: tabular-nums`) untuk timer ujian, nilai, dan tabel CTT.
  - Kop Dokumen Resmi PDF (opsional judul formal): `Instrument Serif` / `Merriweather` dipadukan dengan `Plus Jakarta Sans`.

---

## 6. Hal yang Harus Dihindari (*Don'ts*)

- Jangan menarik, memipihkan, atau mengubah rasio aspek logo.
- Jangan memutar logo atau mengubah kemiringan `75°` huruf **A**.
- Jangan menambahkan *drop shadow*, *glow*, *outline* tambahan, atau gradien dekoratif (melanggar prinsip *Editorial Academic Clarity*).
- Jangan mengubah proporsi atau jarak antara simbol dan *wordmark* di dalam lockup.
- Jangan meletakkan logo berwarna `#1E40AF` langsung di atas latar gelap tanpa menggunakan varian `*-dark` atau `*-white`.
- Jangan mengetik ulang nama `LokaAjar` sebagai pengganti lockup resmi.

---

## 7. Peta Berkas & Panduan Pengiriman

| Direktori | Isi | Kegunaan |
| :--- | :--- | :--- |
| `design/brand/source/` | Master vektor SVG bersih (`color`, `dark`, `white`, `small`, `ink`, `wordmark`) | Sumber utama vektor yang telah diaudit (`99–100/100`) |
| `design/brand/digital/` | Varian SVG & PNG transparan (`512`, `1024`, `1200 px`) dalam `black`, `white`, `mono`, `square`, `app-icon` | Aset siap pakai untuk web, presentasi, dokumen Office/PDF, dan media sosial |
| `design/brand/web-icons/` | `favicon.ico`, `favicon.svg`, `favicon-16/32/48.png`, `apple-touch-icon.png`, `icon-192/512.png`, `maskable-512.png`, `site.webmanifest`, `head-snippet.html` | Ikon tab peramban & PWA untuk Next.js `src/app/` / `public/` |
| `design/brand/board/` | `presentation.html` & `slides/*.png` | Papan presentasi identitas lengkap dengan mockup konteks pendidikan |

> **Catatan Profesional:**
> 1. *Pencarian Merek Dagang:* Panduan ini tidak menggantikan penelusuran hukum merek dagang; disarankan melakukan pengecekan pangkalan data merek (DJKI) dan *reverse image search* sebelum pendaftaran merek resmi.
> 2. *Cetak Offset/Sablon:* Nilai CMYK/Pantone pada tabel di atas adalah perkiraan digital — lakukan uji cetak fisik (*Pantone proofing*) dengan percetakan sebelum produksi massal.
