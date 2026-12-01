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

export const QUESTION_TYPES = ["MCQ", "SHORT_ANSWER", "MATCHING", "ESSAY"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const DIFFICULTY_LABELS = ["EASY", "MEDIUM", "HARD"] as const;
export type DifficultyLabel = (typeof DIFFICULTY_LABELS)[number];

export const QUESTION_SOURCES = ["MANUAL", "IMPORT_EXCEL", "IMPORT_WORD", "AI_DRAFT"] as const;
export type QuestionSource = (typeof QUESTION_SOURCES)[number];

export const VISIBILITY_SCOPES = ["PRIVATE", "SHARED_LIBRARY"] as const;
export type VisibilityScope = (typeof VISIBILITY_SCOPES)[number];

export const AI_QUOTA_REASONS = [
  "DOC_GEN",
  "QUESTION_GEN",
  "GAME_GEN",
  "ROLLBACK_FAILURE",
  "TOPUP",
  "CYCLE_RESET",
] as const;
export type AiQuotaReason = (typeof AI_QUOTA_REASONS)[number];

export const MCQ_OPTION_KEYS = ["A", "B", "C", "D", "E"] as const;
export type McqOptionKey = (typeof MCQ_OPTION_KEYS)[number];

export interface McqOptionItem {
  key: McqOptionKey;
  label_html: string;
}

export interface MatchingPairItem {
  pair_id: string;
  premise_html: string;
  response_html: string;
}

export interface McqOptionsJson {
  type: "MCQ";
  options: McqOptionItem[];
}

export interface ShortAnswerOptionsJson {
  type: "SHORT_ANSWER";
  case_sensitive: boolean;
}

export interface MatchingOptionsJson {
  type: "MATCHING";
  pairs: MatchingPairItem[];
}

export interface EssayOptionsJson {
  type: "ESSAY";
  max_words?: number | null;
}

export type QuestionOptionsJson =
  McqOptionsJson | ShortAnswerOptionsJson | MatchingOptionsJson | EssayOptionsJson;

export interface McqAnswerKeyJson {
  type: "MCQ";
  correct_key: McqOptionKey;
}

export interface ShortAnswerKeyJson {
  type: "SHORT_ANSWER";
  accepted_answers: string[];
  case_sensitive: boolean;
}

export interface MatchingAnswerKeyJson {
  type: "MATCHING";
  correct_pairs: MatchingPairItem[];
}

export interface EssayAnswerKeyJson {
  type: "ESSAY";
  sample_answer?: string | null;
}

export type QuestionAnswerKeyJson =
  McqAnswerKeyJson | ShortAnswerKeyJson | MatchingAnswerKeyJson | EssayAnswerKeyJson;
