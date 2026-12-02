import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  generateExamAnalysisPdf,
  generateExamAnalysisXlsx,
  type ExamAnalysisExportInput,
} from "@/modules/document-export";
import {
  computeAttendanceSummary,
  computeStudentWeightedGrade,
  generateCompetencyDescription,
} from "@/modules/gradebook-erapor/calculator";
import { buildGradebookXlsxBuffer } from "@/modules/gradebook-erapor/exporter";
import {
  createGradebookColumnSchema,
  pullExamToGradebookSchema,
  upsertAttendanceSessionSchema,
} from "@/modules/gradebook-erapor/schemas";
import type { GradebookGridResponse } from "@/modules/gradebook-erapor/service";

function extractCellString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && "text" in value && typeof value.text === "string") {
    return value.text;
  }
  return String(value);
}

describe("TEST-005 M5B Unit: Gradebook Calculator, Competency Narrative, Attendance %, Zod & Formula-Safe Exports", () => {
  it("computes deterministic weighted average, TUNTAS / REMEDIAL / BELUM_LENGKAP statuses, and Indonesian e-Rapor narratives", () => {
    const columns = [
      { id: "c1", weight: 2 },
      { id: "c2", weight: 3 },
      { id: "c3", weight: 5 },
    ];

    const tuntas = computeStudentWeightedGrade({
      columns,
      scoresByColumnId: new Map([
        ["c1", 90],
        ["c2", 95],
        ["c3", 92],
      ]),
      kktpThreshold: 75,
    });
    // (90*2 + 95*3 + 92*5) / 10 = (180 + 285 + 460) / 10 = 92.5
    expect(tuntas.weighted_average).toBe(92.5);
    expect(tuntas.kktp_status).toBe("TUNTAS");
    expect(tuntas.scored_column_count).toBe(3);

    const remedial = computeStudentWeightedGrade({
      columns,
      scoresByColumnId: new Map([
        ["c1", 60],
        ["c2", 70],
        ["c3", 68],
      ]),
      kktpThreshold: 75,
    });
    // (120 + 210 + 340) / 10 = 67
    expect(remedial.weighted_average).toBe(67);
    expect(remedial.kktp_status).toBe("REMEDIAL");

    const incomplete = computeStudentWeightedGrade({
      columns,
      scoresByColumnId: new Map<string, number | null>([
        ["c1", 80],
        ["c2", null],
      ]),
      kktpThreshold: 75,
    });
    expect(incomplete.weighted_average).toBe(80);
    expect(incomplete.kktp_status).toBe("BELUM_LENGKAP");

    const empty = computeStudentWeightedGrade({
      columns: [],
      scoresByColumnId: new Map(),
      kktpThreshold: 75,
    });
    expect(empty.weighted_average).toBeNull();
    expect(empty.kktp_status).toBe("BELUM_LENGKAP");

    const descTuntas = generateCompetencyDescription({
      subjectName: "IPA",
      finalScore: 92.5,
      kktpThreshold: 75,
      kktpStatus: "TUNTAS",
      masteredTopics: ["Listrik Dinamis", "Fotosintesis"],
    });
    expect(descTuntas).toContain("sangat baik");
    expect(descTuntas).toContain("Listrik Dinamis");
    expect(descTuntas).toContain("92.50");

    const descRemedial = generateCompetencyDescription({
      subjectName: "IPA",
      finalScore: 67,
      kktpThreshold: 75,
      kktpStatus: "REMEDIAL",
      unmasteredTopics: ["Energi Terbarukan"],
    });
    expect(descRemedial).toContain("remedial");
    expect(descRemedial).toContain("Energi Terbarukan");
    expect(descRemedial).toContain("67.00");
  });

  it("computes attendance counts and percentage deterministically", () => {
    expect(computeAttendanceSummary([])).toEqual({
      hadir: 0,
      sakit: 0,
      izin: 0,
      alpa: 0,
      total_meetings: 0,
      attendance_pct: null,
    });

    expect(computeAttendanceSummary(["HADIR", "HADIR", "SAKIT", "IZIN", "ALPA", "HADIR"])).toEqual({
      hadir: 3,
      sakit: 1,
      izin: 1,
      alpa: 1,
      total_meetings: 6,
      attendance_pct: 50,
    });
  });

  it("enforces Zod .strict() validation on gradebook and attendance payloads", () => {
    const colInvalid = createGradebookColumnSchema.safeParse({
      classroom_id: "01937c8a-0000-7000-8000-000000000001",
      subject_id: "01937c8a-0000-7000-8000-000000000002",
      category: "HARIAN",
      title: "UH 1",
      weight: 1,
      tenant_id: "01937c8a-0000-7000-8000-000000000099", // extra field rejected
    });
    expect(colInvalid.success).toBe(false);

    const pullBoth = pullExamToGradebookSchema.safeParse({
      exam_session_id: "01937c8a-0000-7000-8000-000000000001",
      column_id: "01937c8a-0000-7000-8000-000000000002",
      create_column: { title: "PAS", category: "PAS", weight: 2 },
    });
    expect(pullBoth.success).toBe(false);

    const dupAttendance = upsertAttendanceSessionSchema.safeParse({
      classroom_id: "01937c8a-0000-7000-8000-000000000001",
      session_date: "2026-12-02",
      records: [
        { student_id: "01937c8a-0000-7000-8000-000000000010", status: "HADIR" },
        { student_id: "01937c8a-0000-7000-8000-000000000010", status: "ALPA" },
      ],
    });
    expect(dupAttendance.success).toBe(false);
  });

  it("generates CTT Analysis PDF (%PDF-) and XLSX (PK/ZIP) with Excel formula injection neutralization", async () => {
    const input: ExamAnalysisExportInput = {
      school: {
        name: "=cmd|' /C calc'!A0 SMP",
        address: "Jl. Pendidikan No. 1",
        npsn: "20109999",
        principal_name: "Drs. Hendra",
        principal_nip: "19700101",
        teacher_name: "Budi Santoso, S.Pd.",
        teacher_nip: "19850101",
        logoBytes: null,
      },
      data: {
        exam_session: {
          id: "01937c8a-0000-7000-8000-000000000010",
          title: "PTS Matematika",
          room_label: "Ruang 1",
          classroom_id: "01937c8a-0000-7000-8000-000000000011",
          classroom_name: "VIII-A",
          subject_id: "01937c8a-0000-7000-8000-000000000012",
          subject_name: "Matematika",
          kktp_threshold: 75,
        },
        analysis: {
          id: "01937c8a-0000-7000-8000-000000000013",
          exam_session_id: "01937c8a-0000-7000-8000-000000000010",
          sample_size_n: 2,
          small_sample_warning: true,
          small_sample_warning_message:
            "Ukuran sampel kecil (N < 15); interpretasi daya beda dan reliabilitas bersifat indikatif.",
          mean_score: 75,
          highest_score: 100,
          lowest_score: 50,
          pass_rate_pct: 50,
          reliability_coeff: 0.65,
          reliability_method: "KR20",
          reliability_predicate: "Tinggi",
          items_metrics: [
            {
              session_question_id: "q1",
              source_question_id: null,
              order_index: 1,
              question_type: "MCQ",
              topic_tag: "@Aljabar",
              weight: 1,
              difficulty_p: 0.5,
              difficulty_category: "SEDANG",
              discrimination_d: 1,
              discrimination_category: "BAIK",
              upper_correct_ratio: 1,
              lower_correct_ratio: 0,
              unanswered_count: 0,
              unanswered_pct: 0,
              distractors: [
                {
                  key: "A",
                  count: 1,
                  selection_pct: 50,
                  is_correct: true,
                  is_effective_distractor: null,
                },
                {
                  key: "B",
                  count: 1,
                  selection_pct: 50,
                  is_correct: false,
                  is_effective_distractor: true,
                },
                {
                  key: "C",
                  count: 0,
                  selection_pct: 0,
                  is_correct: false,
                  is_effective_distractor: false,
                },
                {
                  key: "D",
                  count: 0,
                  selection_pct: 0,
                  is_correct: false,
                  is_effective_distractor: false,
                },
              ],
              all_distractors_effective: false,
              ineffective_distractor_keys: ["C", "D"],
              recommendation: "FIX",
              recommendation_reasons: ["Pengecoh kurang efektif (< 5%): C, D."],
            },
          ],
          topic_mastery: {
            kktp_threshold: 75,
            topics: [
              {
                topic_tag: "@Aljabar",
                question_count: 1,
                total_weight: 1,
                avg_mastery_pct: 50,
                mastered_student_count: 1,
                remedial_student_count: 1,
              },
            ],
            tuntas_students: [
              {
                student_id: "s1",
                attempt_id: "a1",
                final_score_100: 100,
                mastered_topics: ["@Aljabar"],
                unmastered_topics: [],
                full_name: "Budi",
                student_number: "001",
              },
            ],
            remedial_students: [
              {
                student_id: "s2",
                attempt_id: "a2",
                final_score_100: 50,
                mastered_topics: [],
                unmastered_topics: ["@Aljabar"],
                full_name: "=1+1 Remedial",
                student_number: "+002",
              },
            ],
            pending_essay_students: [],
          },
          computed_at: "2026-12-02T03:00:00.000Z",
        },
      },
    };

    const pdfBuf = await generateExamAnalysisPdf(input);
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const xlsxBuf = await generateExamAnalysisXlsx(input);
    expect(xlsxBuf.subarray(0, 2).toString("ascii")).toBe("PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Ringkasan & KKTP",
      "Analisis Butir Soal",
      "Remedial & Pengayaan",
    ]);

    const summarySheet = wb.getWorksheet("Ringkasan & KKTP")!;
    expect(extractCellString(summarySheet.getRow(2).getCell(2).value)).toBe(
      "'=cmd|' /C calc'!A0 SMP"
    );

    const itemsSheet = wb.getWorksheet("Analisis Butir Soal")!;
    expect(extractCellString(itemsSheet.getRow(2).getCell(2).value)).toBe("'@Aljabar");

    const kktpSheet = wb.getWorksheet("Remedial & Pengayaan")!;
    expect(extractCellString(kktpSheet.getRow(3).getCell(2).value)).toBe("'=1+1 Remedial");
    expect(extractCellString(kktpSheet.getRow(3).getCell(3).value)).toBe("'+002");
  });

  it("escapes formula injection in Gradebook e-Rapor and Full XLSX exports", async () => {
    const grid: GradebookGridResponse = {
      school: {
        id: "t1",
        name: "@SMP Merdeka",
        npsn: "20109999",
        address: "Jl. Merdeka",
        principal_name: "Kepala",
        principal_nip: "123",
      },
      classroom: {
        id: "cls1",
        name: "VIII-A",
        grade_level: "8",
        phase: "D",
        academic_year_id: "ay1",
      },
      subject: {
        id: "sub1",
        code: "IPA",
        name: "IPA",
        default_kktp: 75,
      },
      academic_year: {
        id: "ay1",
        label: "2026/2027",
        active_semester: 1,
        is_current: true,
      },
      semester: 1,
      kktp_threshold: 75,
      columns: [
        {
          id: "col1",
          classroom_id: "cls1",
          subject_id: "sub1",
          academic_year_id: "ay1",
          semester: 1,
          category: "HARIAN",
          title: "=SUM(A1:A2)",
          weight: 1,
          source_exam_session_id: null,
          created_at: "2026-12-02T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
          class_average: 85,
        },
      ],
      students: [
        {
          student_id: "s1",
          full_name: "=cmd|' /C calc'!A0",
          student_number: "-2026001",
          gender: "L",
          entries_by_column_id: {
            col1: { entry_id: "e1", score: 85, notes: "+Need follow up" },
          },
          weighted_average: 85,
          kktp_status: "TUNTAS",
          competency_description: "Menunjukkan penguasaan baik pada IPA.",
          attendance_summary: {
            hadir: 4,
            sakit: 0,
            izin: 0,
            alpa: 0,
            total_meetings: 4,
            attendance_pct: 100,
          },
        },
      ],
      summary: {
        total_students: 1,
        tuntas_count: 1,
        remedial_count: 0,
        incomplete_count: 0,
        class_average: 85,
        pass_rate_pct: 100,
      },
    };

    const eraporBuf = await buildGradebookXlsxBuffer(grid, "erapor");
    expect(eraporBuf.subarray(0, 2).toString("ascii")).toBe("PK");

    const fullBuf = await buildGradebookXlsxBuffer(grid, "full");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fullBuf as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);

    const recap = wb.getWorksheet("Rekap Buku Nilai")!;
    expect(extractCellString(recap.getRow(1).getCell(2).value)).toBe("'@SMP Merdeka");
    expect(extractCellString(recap.getRow(7).getCell(4).value)).toBe(
      "'=SUM(A1:A2) (HARIAN, Bobot 1)"
    );
    expect(extractCellString(recap.getRow(8).getCell(2).value)).toBe("'-2026001");
    expect(extractCellString(recap.getRow(8).getCell(3).value)).toBe("'=cmd|' /C calc'!A0");

    const notes = wb.getWorksheet("Catatan Penilaian")!;
    expect(extractCellString(notes.getRow(2).getCell(6).value)).toBe("'+Need follow up");
  });
});
