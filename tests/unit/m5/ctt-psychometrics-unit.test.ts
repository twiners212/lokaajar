import { describe, expect, it } from "vitest";
import { generateExamPrintPdf } from "@/modules/document-export";
import {
  classifyDifficultyP,
  classifyDiscriminationD,
  classifyReliabilityPredicate,
  computeCronbachsAlpha,
  computeExamCttAnalysis,
  computeKr20,
  determineItemRecommendation,
  recalculateAttemptScoresWithEssays,
  SMALL_SAMPLE_WARNING_MESSAGE,
  type CttAttemptAnswerInput,
  type CttAttemptInput,
  type CttQuestionInput,
} from "@/modules/psychometrics-ctt/engine";
import {
  examPrintQuerySchema,
  gradeAttemptEssaysSchema,
} from "@/modules/psychometrics-ctt/schemas";

function buildAnswerMap(entries: CttAttemptAnswerInput[]): Map<string, CttAttemptAnswerInput> {
  return new Map(entries.map((entry) => [entry.session_question_id, entry]));
}

describe("TEST-001 M5A Unit: Deterministic CTT Psychometrics (P, D, Distractors, KR-20, Cronbach's Alpha), Edge Cases & Essay Scoring", () => {
  it("computes P, D (27% upper/lower), distractors, KR-20, and item recommendations within <= 0.001 tolerance on a 20-student pure-MCQ reference dataset", () => {
    const questions: CttQuestionInput[] = [
      {
        session_question_id: "q1",
        source_question_id: null,
        order_index: 1,
        question_type: "MCQ",
        topic_tag: "Aljabar",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "A",
      },
      {
        session_question_id: "q2",
        source_question_id: null,
        order_index: 2,
        question_type: "MCQ",
        topic_tag: "Geometri",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "B",
      },
      {
        session_question_id: "q3",
        source_question_id: null,
        order_index: 3,
        question_type: "MCQ",
        topic_tag: "Statistika",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "C",
      },
      {
        session_question_id: "q4",
        source_question_id: null,
        order_index: 4,
        question_type: "MCQ",
        topic_tag: "Peluang",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "D",
      },
      {
        session_question_id: "q5",
        source_question_id: null,
        order_index: 5,
        question_type: "MCQ",
        topic_tag: "Logika",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "A",
      },
    ];

    // 20 students, sorted from highest to lowest score.
    // Upper 27% = round(0.27 * 20) = 5 students (S01..S05)
    // Lower 27% = 5 students (S16..S20)
    // Keys: Q1=A, Q2=B, Q3=C, Q4=D, Q5=A
    const responseRows: Array<
      readonly [
        "A" | "B" | "C" | "D",
        "A" | "B" | "C" | "D",
        "A" | "B" | "C" | "D",
        "A" | "B" | "C" | "D",
        "A" | "B" | "C" | "D",
      ]
    > = [
      // Upper 5 (S01..S05):
      // Q1: 5/5 correct (A) | Q2: 4/5 (B) | Q3: 5/5 (C) | Q4: 1/5 (D) | Q5: 5/5 (A)
      ["A", "B", "C", "D", "A"], // 5
      ["A", "B", "C", "A", "A"], // 4
      ["A", "B", "C", "B", "A"], // 4
      ["A", "B", "C", "C", "A"], // 4
      ["A", "A", "C", "A", "A"], // 3

      // Middle 10 (S06..S15):
      // Q1: 5/10 correct | Q2: 5/10 | Q3: 9/10 | Q4: 7/10 | Q5: 3/10
      ["A", "B", "C", "D", "B"], // 3
      ["A", "B", "C", "D", "B"], // 3
      ["A", "B", "C", "D", "B"], // 3
      ["A", "B", "C", "D", "C"], // 3
      ["A", "B", "C", "A", "C"], // 3
      ["B", "C", "C", "D", "A"], // 3
      ["B", "D", "C", "D", "A"], // 3
      ["C", "A", "C", "D", "A"], // 3
      ["D", "C", "C", "A", "B"], // 1 (Wait: let's keep strictly <= 2 for S15..S20!)
      ["C", "D", "A", "D", "B"], // 1 (Wait: make S06..S15 >= 2 so S16..S20 are guaranteed lowest)
    ];

    // Replace S14 & S15 to ensure strict separation of middle vs lower 5 (all middle >= 2, all lower <= 1)
    responseRows[13] = ["B", "B", "C", "A", "B"]; // 2 (Q2, Q3)
    responseRows[14] = ["C", "C", "C", "D", "B"]; // 2 (Q3, Q4)

    // Lower 5 (S16..S20) — all total <= 1:
    // Q1: 0/5 | Q2: 3/5 (B) | Q3: 3/5 (C) | Q4: 2/5 (D) | Q5: 2/5 (A)
    // Wait: to keep total <= 1, let's set each of S16..S20 to have at most 1 or 2?
    // Actually let's set S14=2, S15=2, and S16..S20 each <= 1 or 2? Wait:
    // Let's check: S05 has total=3. If middle S06..S15 have >= 2, and lower S16..S20 have <= 2?
    // Better: make lower 5 have total strictly < every middle student!
    // Suppose S14 = ["B","B","C","A","B"] (2), S15 = ["C","B","C","B","B"] (2).
    // And Lower 5 (S16..S20) all have total <= 1 (10 zeros/ones across 5 students -> 5 correct max total):
    // Wait: if Lower 5 has Q1: 0/5, Q2: 1/5, Q3: 2/5, Q4: 2/5, Q5: 0/5 (total 5 correct across 5 students = 1 each!):
    // Then:
    // - Q1: Upper=5/5 (1.0), Middle=5/10, Lower=0/5 (0.0) => P = 10/20 = 0.50 (SEDANG), D = 1.0 - 0.0 = 1.00 (BAIK)
    // - Q2: Upper=4/5 (0.8), Middle=5/10, Lower=3/5? No, let's check D=0.20 => Upper=3/5 (0.6), Lower=2/5 (0.4) -> 0.6-0.4 = 0.20!
    // Let's craft exact deterministic 20-student rows where S01..S05 >= 3, S06..S15 = 2..3, S16..S20 <= 1 or 2 cleanly!
    const cleanRows: Array<readonly [Mcq, Mcq, Mcq, Mcq, Mcq]> = [
      // Upper 5 (scores 5, 4, 4, 4, 4) -> all >= 4
      // Q1=A (5/5=1.0), Q2=B (3/5=0.6), Q3=C (5/5=1.0), Q4=D (2/5=0.4), Q5=A (5/5=1.0)
      ["A", "B", "C", "D", "A"], // 5
      ["A", "B", "C", "D", "A"], // 5 -> make Q4 wrong: ["A","B","C","A","A"] = 4
      ["A", "B", "C", "B", "A"], // 4
      ["A", "C", "C", "D", "A"], // 4
      ["A", "D", "C", "C", "A"], // 3 -> if Q2=A? Wait: 1,3,5 = 3!
      // Middle 10 (scores 2 or 3, wait: S05=3, S06..S15 <= 3, S16..S20 <= 1)
      // Wait: if S05=4, S06..S15=2..3, S16..S20=0..1 -> ZERO TIES at both 27% boundaries!
      // Let's make S05 = 4 by setting S05 = ["A","B","C","A","A"] (4) and S04 = ["A","A","C","D","A"] (4), S03 = ["A","D","C","D","A"] (4), S02 = ["A","B","C","B","A"] (4), S01 = ["A","B","C","D","A"] (5)!
      // Then Upper 5 (scores 5,4,4,4,4): Q1=5/5, Q2=3/5, Q3=5/5, Q4=3/5? Wait: S01,S03,S04 have Q4=D (3/5=0.6). If S03 has Q4=A and Q2=B? Then Q2=4/5, Q4=2/5.
      // Let's check exact counts we want:
      // Q1 (REUSE): P=0.50, D=0.80 => Upper 4/5 (0.8), Mid 6/10, Lower 0/5 (0.0) => total=10/20=0.50, D=0.80. Distractors B(4=20%), C(3=15%), D(3=15%).
      // Q2 (FIX, fair D=0.20): P=0.55 => Upper 3/5 (0.6), Mid 6/10, Lower 2/5 (0.4) => total=11/20=0.55, D=0.20.
      // Q3 (FIX, too easy P=0.85, D=0.40): Upper 5/5 (1.0), Mid 9/10, Lower 3/5 (0.6) => total=17/20=0.85, D=0.40.
      // Q4 (REPLACE, negative D=-0.20): Upper 1/5 (0.2), Mid 7/10, Lower 2/5 (0.4) => total=10/20=0.50, D=-0.20.
      // Q5 (FIX, dead distractor D=0%): P=0.50, D=0.60 => Upper 4/5 (0.8), Mid 5/10, Lower 1/5 (0.2) => total=10/20=0.50, D=0.60, NO ONE picks "D" (only B and C picked)!
      // Let's check row sums for Upper 5:
      // Q1(4)+Q2(3)+Q3(5)+Q4(1)+Q5(4) = 17/5 = avg 3.4! Wait: 3,3,4,4,3 -> all >= 3!
      // Row sums for Lower 5:
      // Q1(0)+Q2(2)+Q3(3)+Q4(2)+Q5(1) = 8/5 = avg 1.6 -> 2,2,2,1,1 -> Wait: if S16..S20 has three 2s and S06..S15 has some 3s:
      // Middle 10 sum: Q1(6)+Q2(6)+Q3(9)+Q4(7)+Q5(5) = 33/10 = avg 3.3!
      // Wait: if Middle avg is 3.3 and Upper avg is 3.4, they'd tie! Let's adjust Q3/Q4 Middle vs Upper so Upper >= 4, Middle = 2..3, Lower <= 2 (strictly sorted)!
    ];
    void cleanRows;
    type Mcq = "A" | "B" | "C" | "D";

    // Strictly separated 20 students:
    // Upper 5 (S01..S05): scores = 5, 4, 4, 4, 4 (all >= 4)
    // Middle 10 (S06..S15): scores = 3, 3, 3, 3, 3, 2, 2, 2, 2, 2 (all 2..3)
    // Lower 5 (S16..S20): scores = 1, 1, 1, 1, 0 (all <= 1)
    // Let's verify exact counts per item:
    // S01: A B C D A = 5 (Q1,Q2,Q3,Q4,Q5)
    // S02: A B C A A = 4 (Q1,Q2,Q3,Q5)
    // S03: A B C B A = 4 (Q1,Q2,Q3,Q5)
    // S04: A C C A A = 3? Need 4 -> make S04 = A B C C A = 4 (Q1,Q2,Q3,Q5) -> wait then Q2=4/5, Q4=1/5!
    // S05: B B C A A = 3? Wait: if Q1=4/5, Q2=4/5, Q3=5/5, Q4=1/5, Q5=5/5 -> total=19: 5,4,4,3,3 (still >=3, if Middle <= 2? No, make Middle 2..3? Wait: if Upper is 5,4,4,4,4 (21), e.g.:
    // Q1=5/5, Q2=4/5, Q3=5/5, Q4=2/5, Q5=5/5 => 21: S01=5, S02=4, S03=4, S04=4, S05=4!
    // Wait: if Lower 5 has Q4=3/5 (negative D = 2/5 - 3/5 = -0.20!) and Q2=3/5 (D = 4/5 - 3/5 = +0.20!):
    // Lower 5 total = Q1(0)+Q2(3)+Q3(1)+Q4(3)+Q5(0) = 7 -> wait S16..S20 scores = 2,2,1,1,1!
    // And Middle 10: make all Middle 10 have score = 3 (total 30)!
    // Check: Upper (all >= 4) > Middle (all === 3) > Lower (all <= 2)! ZERO boundary ties!
    const exactRows: Array<readonly [Mcq, Mcq, Mcq, Mcq, Mcq]> = [
      // Upper 5 (all score 4 or 5):
      // Q1=5/5(1.0), Q2=4/5(0.8), Q3=5/5(1.0), Q4=2/5(0.4), Q5=5/5(1.0)
      ["A", "B", "C", "D", "A"], // 5
      ["A", "B", "C", "D", "A"], // 5 -> change Q4 to B: 4
      ["A", "B", "C", "A", "A"], // 4
      ["A", "B", "C", "B", "A"], // 4
      ["A", "C", "C", "D", "A"], // 4
      // Middle 10 (all score exactly 3):
      // Need 30 correct across Q1..Q5:
      // Let Q1=5/10, Q2=5/10, Q3=10/10, Q4=5/10, Q5=5/10 => 5+5+10+5+5 = 30!
      ["A", "B", "C", "A", "B"], // Q1,Q2,Q3 = 3 (Q5=B)
      ["A", "B", "C", "A", "B"], // Q1,Q2,Q3 = 3 (Q5=B)
      ["A", "B", "C", "B", "C"], // Q1,Q2,Q3 = 3 (Q5=C)
      ["A", "B", "C", "B", "C"], // Q1,Q2,Q3 = 3 (Q5=C)
      ["A", "B", "C", "C", "B"], // Q1,Q2,Q3 = 3 (Q5=B)
      ["B", "A", "C", "D", "A"], // Q3,Q4,Q5 = 3
      ["B", "C", "C", "D", "A"], // Q3,Q4,Q5 = 3
      ["C", "D", "C", "D", "A"], // Q3,Q4,Q5 = 3
      ["D", "A", "C", "D", "A"], // Q3,Q4,Q5 = 3
      ["C", "C", "C", "D", "A"], // Q3,Q4,Q5 = 3
      // Lower 5 (all score 1 or 2 -> strictly < 3):
      // Q1=0/5(0.0), Q2=3/5(0.6), Q3=1/5(0.2), Q4=3/5(0.6), Q5=0/5(0.0)
      ["B", "B", "A", "D", "B"], // Q2,Q4 = 2
      ["C", "B", "B", "D", "C"], // Q2,Q4 = 2
      ["D", "B", "D", "A", "B"], // Q2 = 1
      ["B", "A", "C", "B", "C"], // Q3 = 1
      ["D", "D", "A", "D", "B"], // Q4 = 1
    ];
    // Fix row index 1 (S02) so Q4 is wrong ("B") -> score 4:
    exactRows[1] = ["A", "B", "C", "B", "A"];

    // Verify manually:
    // Q1 (key A): Upper=5, Mid=5, Lower=0 => total=10/20 => P = 0.50 (SEDANG), D = 1.0 - 0.0 = 1.00 (BAIK)
    //    Options: A=10 (50%, correct), B: 2(mid)+2(low)=4 (20%), C: 2(mid)+1(low)=3 (15%), D: 1(mid)+2(low)=3 (15%). All >= 5% -> REUSE!
    // Q2 (key B): Upper=4, Mid=5, Lower=3 => total=12/20 => P = 0.60 (SEDANG), D = 0.8 - 0.6 = 0.20 (CUKUP) -> FIX!
    // Q3 (key C): Upper=5, Mid=10, Lower=1 => total=16/20 => P = 0.80 (MUDAH), D = 1.0 - 0.2 = 0.80 (BAIK) -> FIX (too easy P > 0.70)!
    // Q4 (key D): Upper=2, Mid=5, Lower=3 => total=10/20 => P = 0.50 (SEDANG), D = 0.4 - 0.6 = -0.20 (REVISI_BURUK) -> REPLACE!
    // Q5 (key A): Upper=5, Mid=5, Lower=0 => total=10/20 => P = 0.50 (SEDANG), D = 1.0 - 0.0 = 1.00 (BAIK)
    //    Options: A=10 (50%, correct), B=6 (30%), C=4 (20%), D=0 (0% < 5%!) -> FIX (ineffective distractor D)!

    const attempts: CttAttemptInput[] = exactRows.map((row, idx) => {
      const keys = ["q1", "q2", "q3", "q4", "q5"] as const;
      const correctKeys: readonly Mcq[] = ["A", "B", "C", "D", "A"];
      let correctCount = 0;
      const ansEntries: CttAttemptAnswerInput[] = keys.map((qId, qIdx) => {
        const picked = row[qIdx]!;
        const isCorrect = picked === correctKeys[qIdx];
        if (isCorrect) correctCount += 1;
        return {
          session_question_id: qId,
          score_awarded: isCorrect ? 1 : 0,
          is_correct: isCorrect,
          selected_mcq_key: picked,
        };
      });

      return {
        attempt_id: `att-${String(idx + 1).padStart(2, "0")}`,
        student_id: `stu-${String(idx + 1).padStart(2, "0")}`,
        final_score_100: (correctCount / 5) * 100,
        essay_review_status: "NOT_REQUIRED",
        auto_score: correctCount,
        manual_essay_score: null,
        answers_by_question_id: buildAnswerMap(ansEntries),
      };
    });

    const result = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions,
      submitted_attempts: attempts,
    });

    expect(result.sample_size_n).toBe(20);
    expect(result.small_sample_warning).toBe(false);
    expect(result.small_sample_warning_message).toBeNull();
    expect(result.reliability_method).toBe("KR20");

    // Manual KR-20 verification:
    // p = [0.50, 0.60, 0.80, 0.50, 0.50]
    // pq = [0.25, 0.24, 0.16, 0.25, 0.25] => sum(pq) = 1.15
    // Student totals T = [5,4,4,4,4, 3,3,3,3,3, 3,3,3,3,3, 2,2,1,1,1] => sum=58, mean=2.9
    // sum((T - 2.9)^2):
    //   1*(2.1)^2 + 4*(1.1)^2 + 10*(0.1)^2 + 2*(-0.9)^2 + 3*(-1.9)^2
    //   = 4.41 + 4.84 + 0.10 + 1.62 + 10.83 = 21.80
    // sigma_T^2 = 21.80 / 20 = 1.09
    // KR20 = (5/4) * (1 - 1.15 / 1.09) = 1.25 * (-0.05504587...) = -0.068807...
    const expectedKr20 = (5 / 4) * (1 - 1.15 / 1.09);
    expect(Math.abs(result.reliability_coeff - expectedKr20)).toBeLessThanOrEqual(0.001);
    expect(result.reliability_predicate).toBe("Rendah");

    // Verify all 5 items' P, D, distractors, and recommendations
    const [m1, m2, m3, m4, m5] = result.items_metrics;
    expect(m1?.difficulty_p).toBeCloseTo(0.5, 3);
    expect(m1?.difficulty_category).toBe("SEDANG");
    expect(m1?.discrimination_d).toBeCloseTo(1.0, 3);
    expect(m1?.discrimination_category).toBe("BAIK");
    expect(m1?.all_distractors_effective).toBe(true);
    expect(m1?.recommendation).toBe("REUSE");

    expect(m2?.difficulty_p).toBeCloseTo(0.6, 3);
    expect(m2?.discrimination_d).toBeCloseTo(0.2, 3);
    expect(m2?.discrimination_category).toBe("CUKUP");
    expect(m2?.recommendation).toBe("FIX");

    expect(m3?.difficulty_p).toBeCloseTo(0.8, 3);
    expect(m3?.difficulty_category).toBe("MUDAH");
    expect(m3?.discrimination_d).toBeCloseTo(0.8, 3);
    expect(m3?.recommendation).toBe("FIX");

    expect(m4?.difficulty_p).toBeCloseTo(0.5, 3);
    expect(m4?.discrimination_d).toBeCloseTo(-0.2, 3);
    expect(m4?.discrimination_category).toBe("REVISI_BURUK");
    expect(m4?.recommendation).toBe("REPLACE");

    expect(m5?.difficulty_p).toBeCloseTo(0.5, 3);
    expect(m5?.discrimination_d).toBeCloseTo(1.0, 3);
    expect(m5?.all_distractors_effective).toBe(false);
    expect(m5?.ineffective_distractor_keys).toEqual(["D"]);
    expect(m5?.recommendation).toBe("FIX");

    // Summary stats: scores >= 75 are >= 4/5 (80, 100) => 5 students TUNTAS, 15 REMEDIAL (25%)
    expect(result.pass_rate_pct).toBeCloseTo(25, 2);
    expect(result.highest_score).toBe(100);
    expect(result.lowest_score).toBe(20);
    expect(result.mean_score).toBeCloseTo((58 / 5 / 20) * 100, 2);
    expect(result.topic_mastery.tuntas_students).toHaveLength(5);
    expect(result.topic_mastery.remedial_students).toHaveLength(15);
  });

  it("computes high-reliability KR-20 and Cronbach's Alpha within <= 0.001 tolerance and separates KKTP TUNTAS vs REMEDIAL with unmastered topics", () => {
    // Direct KR-20 positive high-reliability reference dataset (N=6, K=4)
    // S1: [1,1,1,1]=4, S2: [1,1,1,0]=3, S3: [1,1,0,0]=2, S4: [1,0,0,0]=1, S5: [0,0,0,0]=0, S6: [1,1,1,1]=4
    // p = [5/6, 4/6, 3/6, 2/6], pq = [5/36, 8/36, 9/36, 8/36] => sum(pq) = 30/36 = 5/6 = 0.833333...
    // T = [4, 3, 2, 1, 0, 4] => mean = 14/6 = 7/3, var = ((5/3)^2 + (2/3)^2 + (-1/3)^2 + (-4/3)^2 + (-7/3)^2 + (5/3)^2) / 6
    //   = (25 + 4 + 1 + 16 + 49 + 25) / 54 = 120 / 54 = 20 / 9 = 2.222222...
    // KR20 = (4/3) * (1 - (5/6)/(20/9)) = (4/3) * (1 - 45/120) = (4/3) * (75/120) = (4/3) * 0.625 = 0.833333...
    const kr20Matrix = [
      [1, 1, 1, 1],
      [1, 1, 1, 0],
      [1, 1, 0, 0],
      [1, 0, 0, 0],
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ];
    const kr20 = computeKr20(kr20Matrix);
    expect(Math.abs(kr20 - 0.8333)).toBeLessThanOrEqual(0.001);
    expect(classifyReliabilityPredicate(kr20)).toBe("Sangat Tinggi");

    // Mixed / Polytomous exam (N=16 >= 15): MCQ(2) + SHORT_ANSWER(3) + MATCHING(5) + ESSAY(10), total weight = 20
    const mixedQuestions: CttQuestionInput[] = [
      {
        session_question_id: "mq1",
        source_question_id: null,
        order_index: 1,
        question_type: "MCQ",
        topic_tag: "Sistem Gerak",
        weight: 2,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "B",
      },
      {
        session_question_id: "sq1",
        source_question_id: null,
        order_index: 2,
        question_type: "SHORT_ANSWER",
        topic_tag: "Fotosintesis",
        weight: 3,
      },
      {
        session_question_id: "mt1",
        source_question_id: null,
        order_index: 3,
        question_type: "MATCHING",
        topic_tag: "Organ Tubuh",
        weight: 5,
      },
      {
        session_question_id: "es1",
        source_question_id: null,
        order_index: 4,
        question_type: "ESSAY",
        topic_tag: "Ekologi",
        weight: 10,
      },
    ];

    // 16 students spanning high -> low ability across all 4 items
    const mixedScores: Array<readonly [number, number, number, number]> = [
      [2, 3, 5, 10], // 20 -> 100
      [2, 3, 5, 9], // 19 -> 95
      [2, 3, 5, 8], // 18 -> 90
      [2, 3, 5, 8], // 18 -> 90
      [2, 3, 5, 7], // 17 -> 85
      [2, 3, 5, 6], // 16 -> 80
      [2, 3, 5, 5], // 15 -> 75 (TUNTAS boundary! Ekologi=50% < 75%)
      [2, 3, 0, 9], // 14 -> 70 (REMEDIAL, Organ Tubuh unmastered)
      [2, 0, 5, 6], // 13 -> 65 (REMEDIAL, Fotosintesis & Ekologi unmastered)
      [2, 3, 0, 7], // 12 -> 60
      [0, 3, 5, 3], // 11 -> 55
      [2, 0, 0, 6], // 8 -> 40
      [0, 3, 0, 4], // 7 -> 35
      [0, 0, 5, 1], // 6 -> 30
      [0, 0, 0, 4], // 4 -> 20
      [0, 0, 0, 1], // 1 -> 5
    ];

    const mixedAttempts: CttAttemptInput[] = mixedScores.map((row, idx) => {
      const total = row[0] + row[1] + row[2] + row[3];
      return {
        attempt_id: `mix-att-${String(idx + 1).padStart(2, "0")}`,
        student_id: `mix-stu-${String(idx + 1).padStart(2, "0")}`,
        final_score_100: (total / 20) * 100,
        essay_review_status: "COMPLETED",
        auto_score: row[0] + row[1] + row[2],
        manual_essay_score: row[3],
        answers_by_question_id: buildAnswerMap([
          {
            session_question_id: "mq1",
            score_awarded: row[0],
            is_correct: row[0] === 2,
            selected_mcq_key: row[0] === 2 ? "B" : "A",
          },
          {
            session_question_id: "sq1",
            score_awarded: row[1],
            is_correct: row[1] === 3,
          },
          {
            session_question_id: "mt1",
            score_awarded: row[2],
            is_correct: row[2] === 5,
          },
          {
            session_question_id: "es1",
            score_awarded: row[3],
            is_correct: null,
          },
        ]),
      };
    });

    // Manually compute Cronbach's alpha on mixedScores
    const n = mixedScores.length;
    const k = 4;
    let manualSumItemVar = 0;
    for (let j = 0; j < k; j += 1) {
      const meanJ = mixedScores.reduce((acc, r) => acc + r[j]!, 0) / n;
      const varJ = mixedScores.reduce((acc, r) => acc + (r[j]! - meanJ) ** 2, 0) / n;
      manualSumItemVar += varJ;
    }
    const totals = mixedScores.map((r) => r[0] + r[1] + r[2] + r[3]);
    const meanT = totals.reduce((a, b) => a + b, 0) / n;
    const varT = totals.reduce((acc, t) => acc + (t - meanT) ** 2, 0) / n;
    const expectedAlpha = (k / (k - 1)) * (1 - manualSumItemVar / varT);

    const analysis = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: mixedQuestions,
      submitted_attempts: mixedAttempts,
    });

    expect(analysis.sample_size_n).toBe(16);
    expect(analysis.small_sample_warning).toBe(false);
    expect(analysis.reliability_method).toBe("CRONBACH_ALPHA");
    expect(Math.abs(analysis.reliability_coeff - expectedAlpha)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(computeCronbachsAlpha(mixedScores) - expectedAlpha)).toBeLessThanOrEqual(0.001);

    // Polytomous Essay difficulty P = mean(essayScores) / 10
    const manualEssayP = mixedScores.reduce((acc, r) => acc + r[3], 0) / (n * 10);
    const essayMetric = analysis.items_metrics.find((m) => m.session_question_id === "es1")!;
    expect(Math.abs(essayMetric.difficulty_p - manualEssayP)).toBeLessThanOrEqual(0.001);

    // KKTP grouping: 7 students >= 75, 9 students < 75
    expect(analysis.topic_mastery.tuntas_students).toHaveLength(7);
    expect(analysis.topic_mastery.remedial_students).toHaveLength(9);

    const stu7 = analysis.topic_mastery.tuntas_students.find((s) => s.student_id === "mix-stu-07")!;
    expect(stu7.final_score_100).toBe(75);
    expect(stu7.unmastered_topics).toEqual(["Ekologi"]);

    const stu8 = analysis.topic_mastery.remedial_students.find(
      (s) => s.student_id === "mix-stu-08"
    )!;
    expect(stu8.final_score_100).toBe(70);
    expect(stu8.unmastered_topics).toEqual(["Organ Tubuh"]);
    expect(stu8.mastered_topics).toEqual(["Sistem Gerak", "Fotosintesis", "Ekologi"]);
  });

  it("handles N=0, N=1, N<15 small-sample guardrail, P=1, P=0, K=1, and zero-variance edge cases without NaN or division-by-zero", () => {
    const twoMcq: CttQuestionInput[] = [
      {
        session_question_id: "e1",
        source_question_id: null,
        order_index: 1,
        question_type: "MCQ",
        topic_tag: "T1",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "A",
      },
      {
        session_question_id: "e2",
        source_question_id: null,
        order_index: 2,
        question_type: "MCQ",
        topic_tag: "T2",
        weight: 1,
        mcq_options: ["A", "B", "C", "D"],
        mcq_correct_key: "B",
      },
    ];

    // 1. N = 0
    const n0 = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: [],
    });
    expect(n0.sample_size_n).toBe(0);
    expect(n0.small_sample_warning).toBe(true);
    expect(n0.small_sample_warning_message).toBe(SMALL_SAMPLE_WARNING_MESSAGE);
    expect(n0.mean_score).toBeNull();
    expect(n0.highest_score).toBeNull();
    expect(n0.lowest_score).toBeNull();
    expect(n0.pass_rate_pct).toBeNull();
    expect(n0.reliability_coeff).toBe(0);
    expect(Number.isNaN(n0.reliability_coeff)).toBe(false);
    expect(n0.items_metrics[0]?.difficulty_p).toBe(0);
    expect(n0.items_metrics[0]?.discrimination_d).toBe(0);

    // 2. N = 1
    const n1 = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: [
        {
          attempt_id: "a1",
          student_id: "s1",
          final_score_100: 50,
          essay_review_status: "NOT_REQUIRED",
          auto_score: 1,
          manual_essay_score: null,
          answers_by_question_id: buildAnswerMap([
            {
              session_question_id: "e1",
              score_awarded: 1,
              is_correct: true,
              selected_mcq_key: "A",
            },
            {
              session_question_id: "e2",
              score_awarded: 0,
              is_correct: false,
              selected_mcq_key: "C",
            },
          ]),
        },
      ],
    });
    expect(n1.sample_size_n).toBe(1);
    expect(n1.small_sample_warning).toBe(true);
    expect(n1.mean_score).toBe(50);
    expect(n1.reliability_coeff).toBe(0);
    expect(n1.items_metrics[0]?.difficulty_p).toBe(1);
    expect(n1.items_metrics[0]?.discrimination_d).toBe(0);
    expect(n1.items_metrics[1]?.difficulty_p).toBe(0);

    // 3. N = 14 (< 15 warning) vs N = 15 (no warning)
    const makeAllCorrectAttempts = (count: number): CttAttemptInput[] =>
      Array.from({ length: count }, (_, idx) => ({
        attempt_id: `ac-${idx}`,
        student_id: `sc-${idx}`,
        final_score_100: 100,
        essay_review_status: "NOT_REQUIRED",
        auto_score: 2,
        manual_essay_score: null,
        answers_by_question_id: buildAnswerMap([
          { session_question_id: "e1", score_awarded: 1, is_correct: true, selected_mcq_key: "A" },
          { session_question_id: "e2", score_awarded: 1, is_correct: true, selected_mcq_key: "B" },
        ]),
      }));

    // All correct (P = 1, zero variance) with N = 14
    const pAllOne = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: makeAllCorrectAttempts(14),
    });
    expect(pAllOne.small_sample_warning).toBe(true);
    expect(pAllOne.reliability_coeff).toBe(0);
    expect(pAllOne.items_metrics[0]?.difficulty_p).toBe(1);
    expect(pAllOne.items_metrics[0]?.difficulty_category).toBe("MUDAH");
    expect(pAllOne.items_metrics[0]?.discrimination_d).toBe(0);
    expect(pAllOne.items_metrics[0]?.recommendation).toBe("REPLACE");

    // N = 15 removes warning
    const n15 = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: makeAllCorrectAttempts(15),
    });
    expect(n15.small_sample_warning).toBe(false);
    expect(n15.small_sample_warning_message).toBeNull();

    // 4. All wrong (P = 0)
    const pAllZero = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: Array.from({ length: 10 }, (_, idx) => ({
        attempt_id: `az-${idx}`,
        student_id: `sz-${idx}`,
        final_score_100: 0,
        essay_review_status: "NOT_REQUIRED",
        auto_score: 0,
        manual_essay_score: null,
        answers_by_question_id: buildAnswerMap([
          { session_question_id: "e1", score_awarded: 0, is_correct: false, selected_mcq_key: "B" },
          { session_question_id: "e2", score_awarded: 0, is_correct: false, selected_mcq_key: "C" },
        ]),
      })),
    });
    expect(pAllZero.reliability_coeff).toBe(0);
    expect(pAllZero.items_metrics[0]?.difficulty_p).toBe(0);
    expect(pAllZero.items_metrics[0]?.difficulty_category).toBe("SUKAR");
    expect(pAllZero.items_metrics[0]?.discrimination_d).toBe(0);
    expect(pAllZero.items_metrics[0]?.recommendation).toBe("REPLACE");

    // 5. Identical total scores despite opposing item scores ([1,0] vs [0,1] -> total variance = 0)
    const zeroTotalVar = computeExamCttAnalysis({
      kktp_threshold: 75,
      questions: twoMcq,
      submitted_attempts: [
        {
          attempt_id: "zv-1",
          student_id: "zv-s1",
          final_score_100: 50,
          essay_review_status: "NOT_REQUIRED",
          auto_score: 1,
          manual_essay_score: null,
          answers_by_question_id: buildAnswerMap([
            {
              session_question_id: "e1",
              score_awarded: 1,
              is_correct: true,
              selected_mcq_key: "A",
            },
            {
              session_question_id: "e2",
              score_awarded: 0,
              is_correct: false,
              selected_mcq_key: "C",
            },
          ]),
        },
        {
          attempt_id: "zv-2",
          student_id: "zv-s2",
          final_score_100: 50,
          essay_review_status: "NOT_REQUIRED",
          auto_score: 1,
          manual_essay_score: null,
          answers_by_question_id: buildAnswerMap([
            {
              session_question_id: "e1",
              score_awarded: 0,
              is_correct: false,
              selected_mcq_key: "B",
            },
            {
              session_question_id: "e2",
              score_awarded: 1,
              is_correct: true,
              selected_mcq_key: "B",
            },
          ]),
        },
      ],
    });
    expect(zeroTotalVar.reliability_coeff).toBe(0);
    expect(Number.isFinite(zeroTotalVar.reliability_coeff)).toBe(true);
    expect(zeroTotalVar.items_metrics[0]?.discrimination_d).toBe(0);
    expect(zeroTotalVar.items_metrics[1]?.discrimination_d).toBe(0);

    // 6. K = 1 single-item exam & direct KR-20/Alpha empty checks
    expect(computeKr20([])).toBe(0);
    expect(computeKr20([[1, 0]])).toBe(0);
    expect(computeKr20([[1], [0]])).toBe(0);
    expect(computeCronbachsAlpha([])).toBe(0);
    expect(computeCronbachsAlpha([[3]])).toBe(0);
  });

  it("enforces exact P, D, Reliability threshold classifications, essay recalculation, strict Zod schemas & Berita Acara PDF output", async () => {
    expect(classifyDifficultyP(0.2999)).toBe("SUKAR");
    expect(classifyDifficultyP(0.3)).toBe("SEDANG");
    expect(classifyDifficultyP(0.7)).toBe("SEDANG");
    expect(classifyDifficultyP(0.7001)).toBe("MUDAH");

    expect(classifyDiscriminationD(0.3)).toBe("BAIK");
    expect(classifyDiscriminationD(0.2999)).toBe("CUKUP");
    expect(classifyDiscriminationD(0.2)).toBe("CUKUP");
    expect(classifyDiscriminationD(0.1999)).toBe("REVISI_BURUK");

    expect(classifyReliabilityPredicate(0.8)).toBe("Sangat Tinggi");
    expect(classifyReliabilityPredicate(0.7999)).toBe("Tinggi");
    expect(classifyReliabilityPredicate(0.6)).toBe("Tinggi");
    expect(classifyReliabilityPredicate(0.5999)).toBe("Cukup");
    expect(classifyReliabilityPredicate(0.4)).toBe("Cukup");
    expect(classifyReliabilityPredicate(0.3999)).toBe("Rendah");

    expect(
      determineItemRecommendation({
        sampleSizeN: 20,
        difficultyP: 0.5,
        discriminationD: 0.45,
        questionType: "SHORT_ANSWER",
        distractors: null,
      }).recommendation
    ).toBe("REUSE");

    // Partial & full essay recalculation
    const partial = recalculateAttemptScoresWithEssays({
      questions: [
        { id: "o1", question_type: "MCQ", weight: 4 },
        { id: "e1", question_type: "ESSAY", weight: 3 },
        { id: "e2", question_type: "ESSAY", weight: 3 },
      ],
      autoScore: 4,
      essayScoresByQuestionId: new Map<string, number | null>([
        ["e1", 2.5],
        ["e2", null],
      ]),
    });
    expect(partial.essayReviewStatus).toBe("PENDING");
    expect(partial.finalScore100).toBeNull();
    expect(partial.manualEssayScore).toBe(2.5);

    const complete = recalculateAttemptScoresWithEssays({
      questions: [
        { id: "o1", question_type: "MCQ", weight: 4 },
        { id: "e1", question_type: "ESSAY", weight: 3 },
        { id: "e2", question_type: "ESSAY", weight: 3 },
      ],
      autoScore: 4,
      essayScoresByQuestionId: new Map<string, number | null>([
        ["e1", 2.5],
        ["e2", 1.5],
      ]),
    });
    expect(complete.essayReviewStatus).toBe("COMPLETED");
    expect(complete.manualEssayScore).toBe(4);
    expect(complete.finalScore100).toBe(80);

    // Zod strict validation checks
    expect(
      gradeAttemptEssaysSchema.safeParse({
        scores: [{ session_question_id: "01937c8a-0000-7000-8000-000000000001", score_awarded: 5 }],
        tenant_id: "01937c8a-0000-7000-8000-000000000099",
      }).success
    ).toBe(false);

    expect(
      gradeAttemptEssaysSchema.safeParse({
        scores: [
          { session_question_id: "01937c8a-0000-7000-8000-000000000001", score_awarded: 5 },
          { session_question_id: "01937c8a-0000-7000-8000-000000000001", score_awarded: 6 },
        ],
      }).success
    ).toBe(false);

    expect(examPrintQuerySchema.safeParse({ doc: "minutes_berita_acara" }).success).toBe(true);
    expect(examPrintQuerySchema.safeParse({ doc: "invalid_doc" }).success).toBe(false);

    // Berita Acara PDF generation & XSS safety
    const pdfBuf = await generateExamPrintPdf({
      docType: "minutes_berita_acara",
      school: {
        name: "SMP Negeri 1 <script>alert(1)</script>",
        address: "Jl. Merdeka 10",
        npsn: "20201122",
        principal_name: "Dr. Budi",
        principal_nip: "19750101",
        logoBytes: null,
      },
      session: {
        id: "01937c8a-0000-7000-8000-000000000010",
        title: "PTS IPA Ruang A",
        event_title: "PTS Ganjil 2026/2027",
        room_label: "Ruang A",
        session_code: "PTSIPA1A",
        active_token: "ABC123",
        classroom_name: "VIII A",
        subject_name: "IPA",
        proctor_name: "Pengawas A",
        proctor_nip: "19880101",
        duration_minutes: 60,
        scheduled_start_at: null,
      },
      participants: [
        {
          student_id: "s1",
          full_name: "Andi",
          student_number: "1001",
          attempt_status: "SUBMITTED",
          strike_count: 1,
          total_away_seconds: 5,
          submitted_at: "2026-12-01T02:00:00.000Z",
        },
        {
          student_id: "s2",
          full_name: "Budi",
          student_number: "1002",
          attempt_status: "ABSENT",
          strike_count: 0,
          total_away_seconds: 0,
          submitted_at: null,
        },
      ],
      proctorLogs: [
        {
          student_name: "Andi",
          actor_type: "PROCTOR",
          event_type: "EXTRA_TIME",
          duration_seconds: 120,
          note: "Gangguan sinyal <script>xss()</script>",
          created_at: "2026-12-01T01:30:00.000Z",
        },
      ],
      generatedAtIso: "2026-12-01T02:05:00.000Z",
    });

    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBuf.subarray(-16).toString("ascii").trim()).toContain("%%EOF");
    expect(pdfBuf.toString("latin1")).not.toContain("<script>");
  });
});
