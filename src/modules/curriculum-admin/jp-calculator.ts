import type { CurriculumDocType, CurriculumProtaPromesEntry } from "../../db/schema/types";

export const MIN_EFFECTIVE_WEEKS = 1;
export const MAX_EFFECTIVE_WEEKS = 52;
export const MIN_JP_PER_WEEK = 1;
export const MAX_JP_PER_WEEK = 40;

export const CURRICULUM_DOC_HIERARCHY_RANK: Record<CurriculumDocType, number> = {
  PROTA: 1,
  PROMES: 2,
  ATP: 3,
  RPM: 4,
  MODUL_AJAR: 4,
  LKPD: 5,
};

/**
 * Deterministically computes `total_jp = effective_weeks * jp_per_week` (`FR-006`).
 * Rejects non-integers, zero/negative values, and out-of-range academic allocations.
 */
export function calculateTotalJp(effectiveWeeks: number, jpPerWeek: number): number {
  if (
    !Number.isInteger(effectiveWeeks) ||
    effectiveWeeks < MIN_EFFECTIVE_WEEKS ||
    effectiveWeeks > MAX_EFFECTIVE_WEEKS
  ) {
    throw new Error(
      `Jumlah minggu efektif harus berupa bilangan bulat antara ${MIN_EFFECTIVE_WEEKS} hingga ${MAX_EFFECTIVE_WEEKS}.`
    );
  }

  if (!Number.isInteger(jpPerWeek) || jpPerWeek < MIN_JP_PER_WEEK || jpPerWeek > MAX_JP_PER_WEEK) {
    throw new Error(
      `JP per pekan harus berupa bilangan bulat antara ${MIN_JP_PER_WEEK} hingga ${MAX_JP_PER_WEEK}.`
    );
  }

  return effectiveWeeks * jpPerWeek;
}

/**
 * Recalculates each Prota/Promes row's `alokasi_jp` deterministically from `alokasi_minggu * jpPerWeek`.
 */
export function recalculateProtaPromesEntriesJp(
  entries: readonly CurriculumProtaPromesEntry[],
  jpPerWeek: number
): CurriculumProtaPromesEntry[] {
  return entries.map((entry) => ({
    ...entry,
    alokasi_jp: calculateTotalJp(entry.alokasi_minggu, jpPerWeek),
  }));
}

/**
 * Validates acyclic parent -> child progression (`PROTA -> PROMES -> ATP -> RPM/MODUL_AJAR -> LKPD`).
 */
export function isValidParentDocProgression(
  parentDocType: CurriculumDocType,
  childDocType: CurriculumDocType
): boolean {
  return CURRICULUM_DOC_HIERARCHY_RANK[parentDocType] < CURRICULUM_DOC_HIERARCHY_RANK[childDocType];
}
