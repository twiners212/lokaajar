export const PLAN_CODES = ["TRIAL", "HEMAT", "STANDAR", "BESAR"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const EDUCATION_LEVELS = ["SD", "SMP", "SMA", "SMK"] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const TENANT_LEVEL_OPTIONS = ["SD", "SMP", "SMA", "SMK", "BIMBEL"] as const;
export type TenantLevelOption = (typeof TENANT_LEVEL_OPTIONS)[number];

export const CURRICULUM_PHASES = ["A", "B", "C", "D", "E", "F"] as const;
export type CurriculumPhase = (typeof CURRICULUM_PHASES)[number];

export const INSTITUTION_TYPES = ["SEKOLAH", "BIMBEL"] as const;
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

export const TENANT_STATUSES = ["ACTIVE", "SUSPENDED", "DELETION_PENDING"] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const STAFF_ROLES = ["SCHOOL_ADMIN", "TEACHER", "PROCTOR"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const BILLING_CYCLES = ["TRIAL", "MONTHLY", "YEARLY"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const SUBSCRIPTION_STATUSES = ["ACTIVE", "EXPIRED", "CANCELLED"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const STUDENT_GENDERS = ["L", "P"] as const;
export type StudentGender = (typeof STUDENT_GENDERS)[number];

export const TENANT_AUDIT_ACTIONS = [
  "ROLE_UPDATED",
  "DATA_EXPORTED",
  "TENANT_DELETION_REQUESTED",
  "SUBSCRIPTION_CHANGED",
] as const;
export type TenantAuditAction = (typeof TENANT_AUDIT_ACTIONS)[number] | (string & {});

export const GRADUATE_DIMENSION_CODES = [
  "KEIMANAN_KETAKWAAN",
  "KEWARGAAN",
  "PENALARAN_KRITIS",
  "KREATIVITAS",
  "KOLABORASI",
  "KEMANDIRIAN",
  "KESEHATAN",
  "KOMUNIKASI",
] as const;
export type GraduateDimensionCode = (typeof GRADUATE_DIMENSION_CODES)[number];

export interface GraduateDimensionDefinition {
  code: GraduateDimensionCode;
  label: string;
  description: string;
}

/**
 * Official 8 Dimensi Profil Lulusan (Permendikdasmen No. 13 Tahun 2025).
 */
export const OFFICIAL_GRADUATE_DIMENSIONS: readonly GraduateDimensionDefinition[] = [
  {
    code: "KEIMANAN_KETAKWAAN",
    label: "Keimanan dan Ketakwaan terhadap Tuhan Yang Maha Esa",
    description:
      "Menghayati dan mengamalkan nilai spiritual, akhlak mulia, serta kasih sayang terhadap sesama dan lingkungan.",
  },
  {
    code: "KEWARGAAN",
    label: "Kewargaan",
    description:
      "Memiliki rasa cinta tanah air, kesadaran hukum, kepedulian sosial, serta kesiapan berkontribusi di masyarakat global.",
  },
  {
    code: "PENALARAN_KRITIS",
    label: "Penalaran Kritis",
    description:
      "Mampu menganalisis informasi, mengevaluasi argumen berbasis bukti, dan memecahkan masalah secara logis.",
  },
  {
    code: "KREATIVITAS",
    label: "Kreativitas",
    description:
      "Mampu menghasilkan gagasan, karya, dan pendekatan baru yang orisinal serta bermakna.",
  },
  {
    code: "KOLABORASI",
    label: "Kolaborasi",
    description:
      "Mampu bekerja sama secara efektif, empatik, dan bertanggung jawab dalam tim yang beragam.",
  },
  {
    code: "KEMANDIRIAN",
    label: "Kemandirian",
    description:
      "Mampu meregulasi diri, mengambil inisiatif belajar sepanjang hayat, dan bertanggung jawab atas prosesnya.",
  },
  {
    code: "KESEHATAN",
    label: "Kesehatan",
    description:
      "Menjaga kebugaran fisik, kesehatan mental, dan pola hidup seimbang sebagai dasar kesiapan belajar.",
  },
  {
    code: "KOMUNIKASI",
    label: "Komunikasi",
    description:
      "Mampu menyampaikan gagasan secara lisan, tulisan, dan multimodal dengan jelas, santun, dan efektif.",
  },
] as const;

export interface CurriculumGraduateDimensionsJson {
  framework: "PERMENDIKDASMEN_13_2025";
  all_dimensions: readonly GraduateDimensionDefinition[];
  recommended_codes: GraduateDimensionCode[];
}
