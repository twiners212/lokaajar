import {
  OFFICIAL_GRADUATE_DIMENSIONS,
  type CurriculumGraduateDimensionsJson,
  type CurriculumPhase,
  type EducationLevel,
  type GraduateDimensionCode,
  type PlanCode,
} from "../schema/types";

export interface SystemPlanSeedItem {
  code: PlanCode;
  name: string;
  price_monthly_idr: number;
  price_yearly_idr: number;
  max_teachers: number;
  monthly_ai_units: number;
  max_concurrent_exam: number;
  is_active: boolean;
}

export const SYSTEM_SUBSCRIPTION_PLANS: readonly SystemPlanSeedItem[] = [
  {
    code: "TRIAL",
    name: "Uji Coba Gratis",
    price_monthly_idr: 0,
    price_yearly_idr: 0,
    max_teachers: 10,
    monthly_ai_units: 100,
    max_concurrent_exam: 60,
    is_active: true,
  },
  {
    code: "HEMAT",
    name: "Hemat",
    price_monthly_idr: 99_000,
    price_yearly_idr: 990_000,
    max_teachers: 10,
    monthly_ai_units: 500,
    max_concurrent_exam: 60,
    is_active: true,
  },
  {
    code: "STANDAR",
    name: "Standar",
    price_monthly_idr: 199_000,
    price_yearly_idr: 1_990_000,
    max_teachers: 25,
    monthly_ai_units: 1_500,
    max_concurrent_exam: 200,
    is_active: true,
  },
  {
    code: "BESAR",
    name: "Sekolah Besar",
    price_monthly_idr: 349_000,
    price_yearly_idr: 3_490_000,
    max_teachers: 50,
    monthly_ai_units: 3_500,
    max_concurrent_exam: 500,
    is_active: true,
  },
] as const;

export interface SystemCpReferenceSeedItem {
  regulation_code: "PERMENDIKDASMEN_13_2025";
  education_level: EducationLevel;
  phase: CurriculumPhase;
  subject_name: string;
  element_name: string;
  cp_text: string;
  graduate_dimensions: CurriculumGraduateDimensionsJson;
  version: string;
}

function withDimensions(
  recommended_codes: GraduateDimensionCode[]
): CurriculumGraduateDimensionsJson {
  return {
    framework: "PERMENDIKDASMEN_13_2025",
    all_dimensions: OFFICIAL_GRADUATE_DIMENSIONS,
    recommended_codes,
  };
}

/**
 * Official Capaian Pembelajaran (CP) & 8 Dimensi Profil Lulusan references
 * aligned with Permendikdasmen No. 13 Tahun 2025 across SD (Fase A-C),
 * SMP (Fase D), SMA (Fase E-F), and SMK (Fase E-F).
 */
export const PERMENDIKDASMEN_13_2025_CP_SEED: readonly SystemCpReferenceSeedItem[] = [
  // --- SD · Fase A (Kelas 1–2) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "A",
    subject_name: "Bahasa Indonesia",
    element_name: "Menyimak dan Membaca Permulaan",
    cp_text:
      "Peserta didik mampu bersikap menjadi penyimak yang baik, memahami informasi lisan dari teks aural, serta membaca dan memahami kata serta kalimat sederhana tentang diri dan lingkungan terdekat.",
    graduate_dimensions: withDimensions(["KOMUNIKASI", "KEMANDIRIAN", "PENALARAN_KRITIS"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "A",
    subject_name: "Matematika",
    element_name: "Bilangan Cacah",
    cp_text:
      "Peserta didik menunjukkan pemahaman dan memiliki intuisi bilangan pada bilangan cacah sampai 100, termasuk membaca, menulis, menentukan nilai tempat, membandingkan, serta melakukan penjumlahan dan pengurangan.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KEMANDIRIAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "A",
    subject_name: "Pendidikan Pancasila",
    element_name: "Pancasila dan Aturan Lingkungan",
    cp_text:
      "Peserta didik mengenal bendera negara, lagu kebangsaan, simbol serta sila Pancasila dalam lambang negara Garuda Pancasila, dan mematuhi aturan di lingkungan keluarga serta sekolah.",
    graduate_dimensions: withDimensions(["KEIMANAN_KETAKWAAN", "KEWARGAAN", "KOLABORASI"]),
    version: "2025.1",
  },

  // --- SD · Fase B (Kelas 3–4) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "B",
    subject_name: "Ilmu Pengetahuan Alam dan Sosial (IPAS)",
    element_name: "Pemahaman IPAS (Sains dan Sosial)",
    cp_text:
      "Peserta didik menganalisis hubungan antara bentuk serta fungsi bagian tubuh pada manusia dan tumbuhan, siklus hidup makhluk hidup, wujud zat serta perubahannya, dan keragaman budaya di lingkungan sekitar.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KESEHATAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "B",
    subject_name: "Matematika",
    element_name: "Bilangan dan Operasi Hitung",
    cp_text:
      "Peserta didik menunjukkan pemahaman pada bilangan cacah sampai 10.000, melakukan operasi perkalian dan pembagian, mengenal pecahan senilai, serta menyelesaikan masalah sehari-hari yang berkaitan dengan uang dan pengukuran.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KEMANDIRIAN"]),
    version: "2025.1",
  },

  // --- SD · Fase C (Kelas 5–6) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "C",
    subject_name: "Ilmu Pengetahuan Alam dan Sosial (IPAS)",
    element_name: "Sistem Organ, Ekosistem, dan Energi",
    cp_text:
      "Peserta didik memahami sistem organ tubuh manusia dan cara menjaga kesehatannya, menganalisis hubungan antarkomponen ekosistem, memanfaatkan sifat gelombang bunyi/cahaya serta energi listrik, dan memahami kondisi geografis Indonesia.",
    graduate_dimensions: withDimensions([
      "PENALARAN_KRITIS",
      "KESEHATAN",
      "KEWARGAAN",
      "KOLABORASI",
    ]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SD",
    phase: "C",
    subject_name: "Koding dan Kecerdasan Artifisial",
    element_name: "Berpikir Komputasional Dasar",
    cp_text:
      "Peserta didik mampu memahami permasalahan sederhana dalam kehidupan sehari-hari, memecahnya menjadi langkah terurut (algoritma), dan mengenali pemanfaatan kecerdasan artifisial secara bijak dan aman.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KEMANDIRIAN"]),
    version: "2025.1",
  },

  // --- SMP · Fase D (Kelas 7–9) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "IPA",
    element_name: "Pemahaman IPA (Getaran, Gelombang, dan Zat)",
    cp_text:
      "Peserta didik memahami gerak, gaya, tekanan, getaran dan gelombang, pemantulan serta pembiasan cahaya, sifat fisika dan kimia zat, sistem organisasi kehidupan, serta pewarisan sifat untuk memecahkan masalah kontekstual.",
    graduate_dimensions: withDimensions([
      "PENALARAN_KRITIS",
      "KREATIVITAS",
      "KOLABORASI",
      "KOMUNIKASI",
    ]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Matematika",
    element_name: "Aljabar dan Fungsi Linear",
    cp_text:
      "Peserta didik dapat mengenali, memprediksi, dan menggeneralisasi pola dalam bentuk susunan benda dan bilangan, menggunakan bentuk aljabar untuk memodelkan masalah, serta menyelesaikan persamaan dan pertidaksamaan linear satu variabel.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KEMANDIRIAN", "KREATIVITAS"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Bahasa Indonesia",
    element_name: "Membaca, Memirsa, dan Menulis Teks Argumentasi",
    cp_text:
      "Peserta didik mengevaluasi informasi berupa gagasan, pikiran, perasaan, atau pandangan dari teks deskripsi, narasi, eksposisi, dan argumentasi secara logis serta menyajikannya dengan kaidah kebahasaan yang santun.",
    graduate_dimensions: withDimensions(["KOMUNIKASI", "PENALARAN_KRITIS", "KEWARGAAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Bahasa Inggris",
    element_name: "Menyimak-Berbicara dan Membaca-Memirsa",
    cp_text:
      "Peserta didik menggunakan bahasa Inggris untuk berinteraksi dan saling bertukar ide dalam konteks keseharian dan akademik sederhana, serta memahami gagasan utama dan detail tersirat dari teks multimodal.",
    graduate_dimensions: withDimensions(["KOMUNIKASI", "KOLABORASI", "KEWARGAAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "IPS",
    element_name: "Pemahaman Konsep Ruang, Waktu, dan Ekonomi",
    cp_text:
      "Peserta didik memahami keberagaman kondisi geografis Indonesia, konektivitas antarruang, interaksi sosial, perkembangan masyarakat Nusantara, serta kegiatan ekonomi dan literasi finansial dasar.",
    graduate_dimensions: withDimensions(["KEWARGAAN", "PENALARAN_KRITIS", "KOLABORASI"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Informatika",
    element_name: "Berpikir Komputasional dan Literasi Digital",
    cp_text:
      "Peserta didik mampu menerapkan berpikir komputasional untuk menghasilkan beberapa solusi atas persoalan data diskrit bervolume kecil, mengelola jejak digital secara etis, dan memahami dasar pemrograman terstruktur.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KEMANDIRIAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Koding dan Kecerdasan Artifisial",
    element_name: "Algoritma, Pemrograman, dan Etika AI",
    cp_text:
      "Peserta didik mampu merancang program modular sederhana berbasis struktur kontrol, mengevaluasi keandalan keluaran sistem kecerdasan artifisial, serta menerapkan prinsip privasi dan etika digital.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KEWARGAAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Pendidikan Pancasila",
    element_name: "Pancasila, UUD NRI 1945, dan Bhinneka Tunggal Ika",
    cp_text:
      "Peserta didik memahami sejarah perumusan Pancasila dan UUD NRI Tahun 1945, mengidentifikasi keberagaman suku, agama, ras, dan antargolongan dalam bingkai Bhinneka Tunggal Ika, serta berpartisipasi aktif menjaga keutuhan NKRI.",
    graduate_dimensions: withDimensions(["KEWARGAAN", "KEIMANAN_KETAKWAAN", "KOLABORASI"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "Pendidikan Agama dan Budi Pekerti",
    element_name: "Akhlak Mulia dan Moderasi Beragama",
    cp_text:
      "Peserta didik menghayati ajaran agama melalui ibadah yang tekun, membiasakan perilaku jujur, amanah, dan empatik dalam kehidupan bermasyarakat, serta menjunjung toleransi antarumat beragama.",
    graduate_dimensions: withDimensions(["KEIMANAN_KETAKWAAN", "KEWARGAAN", "KOLABORASI"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMP",
    phase: "D",
    subject_name: "PJOK",
    element_name: "Keterampilan Gerak dan Gaya Hidup Aktif",
    cp_text:
      "Peserta didik mempraktikkan variasi keterampilan gerak spesifik permainan dan olahraga, merancang program kebugaran jasmani pribadi, serta menerapkan perilaku hidup bersih dan sehat.",
    graduate_dimensions: withDimensions(["KESEHATAN", "KOLABORASI", "KEMANDIRIAN"]),
    version: "2025.1",
  },

  // --- SMA · Fase E (Kelas 10) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "E",
    subject_name: "Matematika",
    element_name: "Bilangan Eksponen, Barisan, dan Trigonometri Dasar",
    cp_text:
      "Peserta didik menggeneralisasi sifat-sifat bilangan berpangkat dan logaritma, menyelesaikan masalah barisan dan deret aritmetika serta geometri, dan memodelkan fenomena menggunakan perbandingan trigonometri pada segitiga siku-siku.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KEMANDIRIAN", "KREATIVITAS"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "E",
    subject_name: "Fisika",
    element_name: "Pengukuran, Energi Terbarukan, dan Pemanasan Global",
    cp_text:
      "Peserta didik menerapkan prinsip pengukuran ilmiah dengan ketidakpastian, menganalisis konsep usaha dan energi terbarukan, serta merancang solusi berbasis sains untuk mitigasi perubahan iklim.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KEWARGAAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "E",
    subject_name: "Biologi",
    element_name: "Keanekaragaman Hayati, Virus, dan Ekosistem",
    cp_text:
      "Peserta didik menganalisis keterkaitan struktur virus dengan pencegahan penyakit, merumuskan upaya pelestarian keanekaragaman hayati Indonesia, serta mengevaluasi keseimbangan komponen ekosistem.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KESEHATAN", "KEWARGAAN"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "E",
    subject_name: "Kimia",
    element_name: "Struktur Atom, Ikatan Kimia, dan Kimia Hijau",
    cp_text:
      "Peserta didik memahami peran prinsip kimia hijau dalam pembangunan berkelanjutan, menganalisis konfigurasi elektron dan letak unsur dalam tabel periodik, serta memodelkan ikatan kimia dan hukum dasar kimia.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KEWARGAAN"]),
    version: "2025.1",
  },

  // --- SMA · Fase F (Kelas 11–12) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "F",
    subject_name: "Matematika",
    element_name: "Fungsi, Kalkulus Dasar, dan Statistika Inferensial",
    cp_text:
      "Peserta didik memodelkan fenomena menggunakan fungsi komposisi dan invers, menerapkan turunan dan integral dasar dalam optimasi masalah nyata, serta menganalisis data menggunakan distribusi peluang dan statistika.",
    graduate_dimensions: withDimensions(["PENALARAN_KRITIS", "KREATIVITAS", "KOMUNIKASI"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMA",
    phase: "F",
    subject_name: "Koding dan Kecerdasan Artifisial",
    element_name: "Pemodelan Data dan Pengembangan Aplikasi AI",
    cp_text:
      "Peserta didik mampu merancang alur pemrosesan data terstruktur, membangun prototipe model pembelajaran mesin sederhana atau integrasi API AI secara bertanggung jawab, serta mengaudit bias dan privasi sistem.",
    graduate_dimensions: withDimensions([
      "PENALARAN_KRITIS",
      "KREATIVITAS",
      "KOLABORASI",
      "KOMUNIKASI",
    ]),
    version: "2025.1",
  },

  // --- SMK · Fase E & F (Kelas 10–12) ---
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMK",
    phase: "E",
    subject_name: "Dasar-Dasar Program Keahlian",
    element_name: "Proses Bisnis, K3LH, dan Etika Kerja Industri",
    cp_text:
      "Peserta didik memahami proses bisnis bidang keahlian secara menyeluruh, menerapkan standar Keselamatan dan Kesehatan Kerja serta Lingkungan Hidup (K3LH), dan menunjukkan budaya kerja profesional serta kemandirian.",
    graduate_dimensions: withDimensions(["KEMANDIRIAN", "KESEHATAN", "KOLABORASI"]),
    version: "2025.1",
  },
  {
    regulation_code: "PERMENDIKDASMEN_13_2025",
    education_level: "SMK",
    phase: "F",
    subject_name: "Konsentrasi Keahlian dan Projek Kreatif Kewirausahaan",
    element_name: "Produksi Jasa/Produk Berstandar Industri",
    cp_text:
      "Peserta didik merancang, memproduksi, menguji kualitas, dan memasarkan produk barang atau jasa sesuai standar dunia kerja serta menyusun laporan evaluasi usaha secara akuntabel.",
    graduate_dimensions: withDimensions(["KREATIVITAS", "KOLABORASI", "KEMANDIRIAN", "KOMUNIKASI"]),
    version: "2025.1",
  },
] as const;
