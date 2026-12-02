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
  "TENANT_DELETION_CANCELLED",
  "TENANT_DELETION_EXECUTED",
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

export const CURRICULUM_DOC_TYPES = [
  "PROTA",
  "PROMES",
  "ATP",
  "RPM",
  "MODUL_AJAR",
  "LKPD",
] as const;
export type CurriculumDocType = (typeof CURRICULUM_DOC_TYPES)[number];

export const CURRICULUM_INSTRUMENT_KINDS = ["FORMATIF", "SUMATIF", "OBSERVASI"] as const;
export type CurriculumInstrumentKind = (typeof CURRICULUM_INSTRUMENT_KINDS)[number];

export interface CurriculumPengalamanBelajar {
  memahami: string;
  mengaplikasi: string;
  merefleksi: string;
}

export interface CurriculumRpmModulAjarTab {
  identifikasi: string;
  desain_pembelajaran: string;
  pengalaman_belajar: CurriculumPengalamanBelajar;
  asesmen: string;
}

export interface CurriculumLkpdActivity {
  nomor: number;
  judul: string;
  instruksi: string;
  hasil_yang_diharapkan: string;
}

export interface CurriculumLkpdTab {
  judul: string;
  petunjuk_belajar: string;
  aktivitas: CurriculumLkpdActivity[];
}

export interface CurriculumRubrikCriterion {
  aspek: string;
  indikator_mahir: string;
  indikator_cakap: string;
  indikator_berkembang: string;
  bobot_persen: number;
}

export interface CurriculumRubrikTab {
  skala_penilaian: string;
  kriteria: CurriculumRubrikCriterion[];
}

export interface CurriculumInstrumentItem {
  nomor: number;
  jenis: CurriculumInstrumentKind;
  pertanyaan: string;
  kunci_atau_panduan: string;
}

export interface CurriculumInstrumenTab {
  ringkasan: string;
  daftar_pertanyaan: CurriculumInstrumentItem[];
}

export interface CurriculumRefleksiTab {
  refleksi_guru: string[];
  refleksi_peserta_didik: string[];
  rencana_tindak_lanjut: string;
}

export interface CurriculumProtaPromesEntry {
  materi_pokok: string;
  alokasi_minggu: number;
  alokasi_jp: number;
  bulan_atau_pekan?: string;
  keterangan?: string;
}

export interface CurriculumProtaPromesSection {
  semester: "1" | "2" | "TAHUNAN";
  entries: CurriculumProtaPromesEntry[];
}

export interface CurriculumAtpEntry {
  kode_tp: string;
  tujuan_pembelajaran: string;
  materi_pokok: string;
  estimasi_jp: number;
  profil_lulusan_terkait: GraduateDimensionCode[];
}

export interface CurriculumAtpSection {
  alur_tujuan: CurriculumAtpEntry[];
}

export interface CurriculumContentJson {
  topic?: string;
  grade_level?: string;
  cp_summary?: string;
  learning_objectives?: string[];
  rpm_modul_ajar: CurriculumRpmModulAjarTab;
  lkpd: CurriculumLkpdTab;
  rubrik: CurriculumRubrikTab;
  instrumen: CurriculumInstrumenTab;
  refleksi: CurriculumRefleksiTab;
  prota_promes?: CurriculumProtaPromesSection;
  atp?: CurriculumAtpSection;
}

export const EXAM_EVENT_STATUSES = ["DRAFT", "ACTIVE", "COMPLETED"] as const;
export type ExamEventStatus = (typeof EXAM_EVENT_STATUSES)[number];

export const EXAM_SESSION_STATUSES = ["DRAFT", "OPEN", "CLOSED", "ARCHIVED"] as const;
export type ExamSessionStatus = (typeof EXAM_SESSION_STATUSES)[number];

export const EXAM_ATTEMPT_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "LOCKED",
  "SUBMITTED",
  "ABSENT",
] as const;
export type ExamAttemptStatus = (typeof EXAM_ATTEMPT_STATUSES)[number];

export const EXAM_SUBMISSION_REASONS = ["STUDENT", "TIMEOUT", "PROCTOR_FORCE"] as const;
export type ExamSubmissionReason = (typeof EXAM_SUBMISSION_REASONS)[number];

export const ESSAY_REVIEW_STATUSES = ["NOT_REQUIRED", "PENDING", "COMPLETED"] as const;
export type EssayReviewStatus = (typeof ESSAY_REVIEW_STATUSES)[number];

export const EXAM_PROCTOR_ACTOR_TYPES = ["STUDENT_CLIENT", "PROCTOR", "SYSTEM"] as const;
export type ExamProctorActorType = (typeof EXAM_PROCTOR_ACTOR_TYPES)[number];

export const EXAM_PROCTOR_EVENT_TYPES = [
  "PAGE_EXIT",
  "LOCKED",
  "UNLOCKED",
  "DEVICE_RESET",
  "EXTRA_TIME",
  "FORCE_SUBMIT",
  "MARKED_ABSENT",
  "LATE_CUTOFF",
] as const;
export type ExamProctorEventType = (typeof EXAM_PROCTOR_EVENT_TYPES)[number];

export const EXAM_NETWORK_STATUSES = ["ONLINE", "RECONNECTING", "OFFLINE", "POOR_SIGNAL"] as const;
export type ExamNetworkStatus = (typeof EXAM_NETWORK_STATUSES)[number];

export interface ExamQuestionSnapshotJson {
  source_question_id: string | null;
  question_type: QuestionType;
  topic_tag: string;
  difficulty_label: DifficultyLabel;
  stem_html: string;
  media_path: string | null;
  options_json: QuestionOptionsJson;
  answer_key_json: QuestionAnswerKeyJson;
  rubric_text: string | null;
}

export interface McqAnswerPayload {
  selected_key: McqOptionKey;
}

export interface ShortAnswerPayload {
  text: string;
}

export interface MatchingAnswerPairSelection {
  pair_id: string;
  response_key: string;
}

export interface MatchingAnswerPayload {
  pairs: MatchingAnswerPairSelection[];
}

export interface EssayAnswerPayload {
  text: string;
}

export type ExamAnswerPayload =
  McqAnswerPayload | ShortAnswerPayload | MatchingAnswerPayload | EssayAnswerPayload;

export const RELIABILITY_METHODS = ["KR20", "CRONBACH_ALPHA"] as const;
export type ReliabilityMethod = (typeof RELIABILITY_METHODS)[number];

export const RELIABILITY_PREDICATES = ["Sangat Tinggi", "Tinggi", "Cukup", "Rendah"] as const;
export type ReliabilityPredicate = (typeof RELIABILITY_PREDICATES)[number];

export const ITEM_DIFFICULTY_CATEGORIES = ["SUKAR", "SEDANG", "MUDAH"] as const;
export type ItemDifficultyCategory = (typeof ITEM_DIFFICULTY_CATEGORIES)[number];

export const ITEM_DISCRIMINATION_CATEGORIES = ["BAIK", "CUKUP", "REVISI_BURUK"] as const;
export type ItemDiscriminationCategory = (typeof ITEM_DISCRIMINATION_CATEGORIES)[number];

export const ITEM_RECOMMENDATIONS = ["REUSE", "FIX", "REPLACE"] as const;
export type ItemRecommendation = (typeof ITEM_RECOMMENDATIONS)[number];

export interface ItemDistractorMetricJson {
  key: McqOptionKey;
  count: number;
  selection_pct: number;
  is_correct: boolean;
  is_effective_distractor: boolean | null;
}

export interface ExamItemMetricJson {
  session_question_id: string;
  source_question_id: string | null;
  order_index: number;
  question_type: QuestionType;
  topic_tag: string;
  weight: number;
  difficulty_p: number;
  difficulty_category: ItemDifficultyCategory;
  discrimination_d: number;
  discrimination_category: ItemDiscriminationCategory;
  upper_correct_ratio: number;
  lower_correct_ratio: number;
  unanswered_count: number;
  unanswered_pct: number;
  distractors: ItemDistractorMetricJson[] | null;
  all_distractors_effective: boolean | null;
  ineffective_distractor_keys: McqOptionKey[] | null;
  recommendation: ItemRecommendation;
  recommendation_reasons: string[];
}

export interface TopicMasteryItemJson {
  topic_tag: string;
  question_count: number;
  total_weight: number;
  avg_mastery_pct: number | null;
  mastered_student_count: number;
  remedial_student_count: number;
}

export interface StudentKktpRecordJson {
  student_id: string;
  attempt_id: string;
  final_score_100: number;
  mastered_topics: string[];
  unmastered_topics: string[];
}

export interface PendingEssayStudentJson {
  student_id: string;
  attempt_id: string;
  auto_score: number;
}

export interface ExamTopicMasteryJson {
  kktp_threshold: number;
  topics: TopicMasteryItemJson[];
  tuntas_students: StudentKktpRecordJson[];
  remedial_students: StudentKktpRecordJson[];
  pending_essay_students: PendingEssayStudentJson[];
}

export const GRADEBOOK_CATEGORIES = ["HARIAN", "TUGAS", "SUMATIF", "PAS"] as const;
export type GradebookCategory = (typeof GRADEBOOK_CATEGORIES)[number];

export const ATTENDANCE_STATUSES = ["HADIR", "SAKIT", "IZIN", "ALPA"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const PAYMENT_TX_TYPES = ["SUBSCRIPTION", "AI_TOPUP"] as const;
export type PaymentTxType = (typeof PAYMENT_TX_TYPES)[number];

export const PAYMENT_CHANNELS = ["VA_SANDBOX", "QRIS_SANDBOX", "DEMO_SIMULATION"] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export const PAYMENT_TX_STATUSES = ["PENDING", "PAID", "EXPIRED", "FAILED"] as const;
export type PaymentTxStatus = (typeof PAYMENT_TX_STATUSES)[number];

/**
 * Strictly ONLY the 3 official Phase 1 MVP classroom game modes (`FR-016`, `PDR-001`, `PDR-002`).
 */
export const GAME_MODES = ["KUIS_SERENTAK", "TARIK_TAMBANG_TIM", "TANTANGAN_KELAS"] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const GAME_PLAY_MODES = ["LIVE", "HOMEWORK", "SPLIT_SCREEN"] as const;
export type GamePlayMode = (typeof GAME_PLAY_MODES)[number];

export const GAME_SESSION_STATUSES = ["LOBBY", "RUNNING", "PAUSED", "FINISHED"] as const;
export type GameSessionStatus = (typeof GAME_SESSION_STATUSES)[number];

export const GAME_TEAM_SIDES = ["A", "B", "COOP"] as const;
export type GameTeamSide = (typeof GAME_TEAM_SIDES)[number];

export interface GameQuestionSnapshot {
  question_id: string;
  order_index: number;
  topic_tag: string;
  stem_html: string;
  media_path: string | null;
  options: McqOptionItem[];
  correct_key: McqOptionKey;
}

export interface GameTugOfWarConfigJson {
  rope_position: number;
  base_pull_force: number;
  win_threshold: number;
  winner_team: "A" | "B" | "DRAW" | null;
}

export interface GameCoopBossConfigJson {
  boss_name: string;
  hp_per_question_per_participant: number;
  damage_per_correct: number;
  critical_multiplier: number;
  boss_hp_max: number;
  boss_hp_current: number;
  boss_defeated: boolean;
}

export interface GameSessionConfigJson {
  question_snapshots: GameQuestionSnapshot[];
  time_per_question_sec: number;
  max_participants: number;
  allow_nickname: boolean;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  shuffle_seed: number;
  points_per_correct: number;
  round_started_at_utc: string | null;
  round_ends_at_utc: string | null;
  paused_remaining_ms: number | null;
  tug_of_war?: GameTugOfWarConfigJson;
  coop_boss?: GameCoopBossConfigJson;
}
