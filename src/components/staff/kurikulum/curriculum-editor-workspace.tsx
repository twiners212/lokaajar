"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FilePlus2,
  FileText,
  Info,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CURRICULUM_DOC_TYPES,
  CURRICULUM_PHASES,
  GRADUATE_DIMENSION_CODES,
  OFFICIAL_GRADUATE_DIMENSIONS,
  VISIBILITY_SCOPES,
  type CurriculumContentJson,
  type CurriculumDocType,
  type CurriculumPhase,
  type GraduateDimensionCode,
  type VisibilityScope,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson, ROLE_LABELS } from "../providers";
import { useStaffContext } from "../staff-shell";
import {
  CurriculumContentEditor,
  normalizeContentJsonForEditing,
} from "./curriculum-content-editor";
import {
  createEmptyCurriculumContent,
  DOC_TYPE_LABELS,
  DOC_TYPE_SHORT_LABELS,
  downloadCurriculumDocumentExport,
  FACILITY_PRESETS,
  formatIndonesianDateTime,
  isValidParentDocCandidate,
  PEDAGOGY_PRESETS,
  PHASE_LABELS,
  type CpReferencesResponse,
  type CurriculumDocumentDetail,
  type CurriculumDocumentDetailResponse,
  type CurriculumDocumentListResponse,
  type GenerateCurriculumAiResponse,
  type SubjectOption,
} from "./types";

const curriculumFormSchema = z.object({
  doc_type: z.enum(CURRICULUM_DOC_TYPES),
  title: z.string().trim().max(200, "Judul dokumen maksimal 200 karakter."),
  subject_id: z.string().uuid("Pilih mata pelajaran terlebih dahulu."),
  grade_phase: z.enum(CURRICULUM_PHASES),
  grade_level: z.string().trim().max(32, "Kelas maksimal 32 karakter."),
  cp_reference_id: z.string().nullable(),
  cp_text: z.string().trim().max(4000, "Teks CP maksimal 4.000 karakter."),
  parent_doc_id: z.string().nullable(),
  topic: z.string().trim().max(200, "Topik materi maksimal 200 karakter."),
  effective_weeks: z.coerce
    .number({ invalid_type_error: "Minggu efektif harus berupa angka." })
    .int("Minggu efektif harus bilangan bulat.")
    .min(1, "Minimal 1 minggu efektif.")
    .max(52, "Maksimal 52 minggu efektif."),
  jp_per_week: z.coerce
    .number({ invalid_type_error: "JP per pekan harus berupa angka." })
    .int("JP per pekan harus bilangan bulat.")
    .min(1, "Minimal 1 JP per pekan.")
    .max(40, "Maksimal 40 JP per pekan."),
  pedagogy_model: z
    .string()
    .trim()
    .min(1, "Praktik pedagogis wajib diisi.")
    .max(120, "Praktik pedagogis maksimal 120 karakter."),
  graduate_dimensions: z
    .array(z.enum(GRADUATE_DIMENSION_CODES))
    .min(1, "Pilih minimal 1 Dimensi Profil Lulusan.")
    .max(8),
  facility_presets: z.array(z.string()),
  facility_notes: z.string().trim().max(300, "Catatan fasilitas maksimal 300 karakter."),
  visibility: z.enum(VISIBILITY_SCOPES),
});

type CurriculumFormValues = z.infer<typeof curriculumFormSchema>;

function parseFacilityContext(raw: string): { presets: string[]; notes: string } {
  const parts = raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  const presets: string[] = [];
  const otherParts: string[] = [];

  for (const part of parts) {
    if ((FACILITY_PRESETS as readonly string[]).includes(part)) {
      presets.push(part);
    } else {
      otherParts.push(part);
    }
  }

  return { presets, notes: otherParts.join("; ") };
}

function buildFacilityContext(presets: string[], notes: string): string {
  const cleanNotes = notes.trim();
  const combined = [...presets, ...(cleanNotes ? [cleanNotes] : [])];
  return combined.join("; ").slice(0, 500);
}

function prepareContentForSubmit(
  content: CurriculumContentJson,
  docType: CurriculumDocType,
  jpPerWeek: number,
  topic?: string,
  cpSummary?: string
): CurriculumContentJson {
  const safeJp = Math.max(1, Math.min(40, Math.round(jpPerWeek) || 1));

  return {
    ...(topic?.trim() ? { topic: topic.trim() } : content.topic ? { topic: content.topic } : {}),
    ...(content.grade_level ? { grade_level: content.grade_level } : {}),
    ...(cpSummary?.trim()
      ? { cp_summary: cpSummary.trim() }
      : content.cp_summary
        ? { cp_summary: content.cp_summary }
        : {}),
    ...(content.learning_objectives
      ? {
          learning_objectives: content.learning_objectives
            .map((item) => item.trim())
            .filter(Boolean),
        }
      : {}),
    rpm_modul_ajar: {
      identifikasi: content.rpm_modul_ajar.identifikasi,
      desain_pembelajaran: content.rpm_modul_ajar.desain_pembelajaran,
      pengalaman_belajar: {
        memahami: content.rpm_modul_ajar.pengalaman_belajar.memahami,
        mengaplikasi: content.rpm_modul_ajar.pengalaman_belajar.mengaplikasi,
        merefleksi: content.rpm_modul_ajar.pengalaman_belajar.merefleksi,
      },
      asesmen: content.rpm_modul_ajar.asesmen,
    },
    lkpd: {
      judul: content.lkpd.judul.trim(),
      petunjuk_belajar: content.lkpd.petunjuk_belajar,
      aktivitas: content.lkpd.aktivitas.map((act, idx) => ({
        nomor: idx + 1,
        judul: act.judul.trim() || `Aktivitas ${idx + 1}`,
        instruksi: act.instruksi,
        hasil_yang_diharapkan: act.hasil_yang_diharapkan,
      })),
    },
    rubrik: {
      skala_penilaian: content.rubrik.skala_penilaian.trim() || "Skala 1-4 (Berkembang - Mahir)",
      kriteria: content.rubrik.kriteria.map((crit, idx) => ({
        aspek: crit.aspek.trim() || `Kriteria ${idx + 1}`,
        indikator_mahir: crit.indikator_mahir,
        indikator_cakap: crit.indikator_cakap,
        indikator_berkembang: crit.indikator_berkembang,
        bobot_persen: Math.max(0, Math.min(100, Math.round(crit.bobot_persen) || 0)),
      })),
    },
    instrumen: {
      ringkasan: content.instrumen.ringkasan,
      daftar_pertanyaan: content.instrumen.daftar_pertanyaan.map((item, idx) => ({
        nomor: idx + 1,
        jenis: item.jenis,
        pertanyaan: item.pertanyaan,
        kunci_atau_panduan: item.kunci_atau_panduan,
      })),
    },
    refleksi: {
      refleksi_guru: content.refleksi.refleksi_guru.map((l) => l.trim()).filter(Boolean),
      refleksi_peserta_didik: content.refleksi.refleksi_peserta_didik
        .map((l) => l.trim())
        .filter(Boolean),
      rencana_tindak_lanjut: content.refleksi.rencana_tindak_lanjut,
    },
    ...(docType === "PROTA" || docType === "PROMES"
      ? {
          prota_promes: {
            semester: content.prota_promes?.semester ?? (docType === "PROTA" ? "TAHUNAN" : "1"),
            entries: (content.prota_promes?.entries ?? []).map((entry, idx) => ({
              materi_pokok: entry.materi_pokok.trim() || `Materi Pokok ${idx + 1}`,
              alokasi_minggu: Math.max(1, Math.min(52, Math.round(entry.alokasi_minggu) || 1)),
              alokasi_jp: Math.max(1, Math.min(52, Math.round(entry.alokasi_minggu) || 1)) * safeJp,
              ...(entry.bulan_atau_pekan?.trim()
                ? { bulan_atau_pekan: entry.bulan_atau_pekan.trim() }
                : {}),
              ...(entry.keterangan?.trim() ? { keterangan: entry.keterangan.trim() } : {}),
            })),
          },
        }
      : content.prota_promes
        ? { prota_promes: content.prota_promes }
        : {}),
    ...(docType === "ATP"
      ? {
          atp: {
            alur_tujuan: (content.atp?.alur_tujuan ?? []).map((tp, idx) => ({
              kode_tp: tp.kode_tp.trim() || `TP-${idx + 1}`,
              tujuan_pembelajaran:
                tp.tujuan_pembelajaran.trim() || "Peserta didik mampu memahami konsep materi.",
              materi_pokok: tp.materi_pokok.trim() || `Materi Pokok ${idx + 1}`,
              estimasi_jp: Math.max(1, Math.min(1000, Math.round(tp.estimasi_jp) || 1)),
              profil_lulusan_terkait: tp.profil_lulusan_terkait,
            })),
          },
        }
      : content.atp
        ? { atp: content.atp }
        : {}),
  };
}

/**
 * SCR-04 — Guided Curriculum 13/2025 Generator & Split-View Structured Editor (`FR-006`, `FR-007`).
 */
export function CurriculumEditorWorkspace() {
  const context = useStaffContext();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const initialDocIdParam = searchParams.get("docId");
  const isTeacher = context.user.active_role === "TEACHER";
  const canSwitchToTeacher = context.user.available_roles.includes("TEACHER");

  const [selectedDocId, setSelectedDocId] = React.useState<string | null>(initialDocIdParam);
  const [mobilePanel, setMobilePanel] = React.useState<"form" | "editor">(
    initialDocIdParam ? "editor" : "form"
  );
  const [contentState, setContentState] = React.useState<CurriculumContentJson>(() =>
    createEmptyCurriculumContent("RPM")
  );
  const [idempotencyKey, setIdempotencyKey] = React.useState<string>(() => crypto.randomUUID());
  const [statusNotice, setStatusNotice] = React.useState<{
    tone: "success" | "info" | "danger";
    text: string;
  } | null>(null);
  const [exportingFormat, setExportingFormat] = React.useState<"docx" | "pdf" | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);

  // Sync URL ?docId= changes (e.g. navigated from Task Hub or Pustaka Bersama)
  React.useEffect(() => {
    if (initialDocIdParam && initialDocIdParam !== selectedDocId) {
      setSelectedDocId(initialDocIdParam);
      setMobilePanel("editor");
    }
  }, [initialDocIdParam, selectedDocId]);

  const subjectsQuery = useQuery({
    queryKey: ["subjects", context.tenant.id],
    queryFn: () => fetchApiJson<{ subjects: SubjectOption[] }>("/api/v1/subjects"),
  });

  const myDocsQuery = useQuery({
    queryKey: ["curriculum-documents", "mine", context.tenant.id],
    queryFn: () =>
      fetchApiJson<CurriculumDocumentListResponse>(
        "/api/v1/curriculum/documents?scope=mine&limit=100"
      ),
  });

  const activeDocQuery = useQuery({
    queryKey: ["curriculum-document", selectedDocId],
    queryFn: () =>
      fetchApiJson<CurriculumDocumentDetailResponse>(
        `/api/v1/curriculum/documents/${selectedDocId}`
      ),
    enabled: Boolean(selectedDocId),
  });

  const subjects = React.useMemo(
    () => subjectsQuery.data?.subjects ?? [],
    [subjectsQuery.data?.subjects]
  );
  const myDocs = React.useMemo(
    () => myDocsQuery.data?.documents ?? [],
    [myDocsQuery.data?.documents]
  );
  const activeDoc: CurriculumDocumentDetail | null = activeDocQuery.data?.document ?? null;
  const canEditDoc = isTeacher && (!activeDoc || activeDoc.can_edit);

  const form = useForm<CurriculumFormValues>({
    resolver: zodResolver(curriculumFormSchema),
    defaultValues: {
      doc_type: "RPM",
      title: "",
      subject_id: "",
      grade_phase: "D",
      grade_level: "",
      cp_reference_id: null,
      cp_text: "",
      parent_doc_id: null,
      topic: "",
      effective_weeks: 4,
      jp_per_week: 5,
      pedagogy_model: PEDAGOGY_PRESETS[0],
      graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI", "KOMUNIKASI"],
      facility_presets: [],
      facility_notes: "",
      visibility: "PRIVATE",
    },
  });

  const watchedDocType = form.watch("doc_type");
  const watchedSubjectId = form.watch("subject_id");
  const watchedPhase = form.watch("grade_phase");
  const watchedWeeks = form.watch("effective_weeks");
  const watchedJpPerWeek = form.watch("jp_per_week");
  const watchedDimensions = form.watch("graduate_dimensions");
  const watchedFacilityPresets = form.watch("facility_presets");
  const watchedVisibility = form.watch("visibility");
  const watchedTitle = form.watch("title");
  const watchedCpRefId = form.watch("cp_reference_id");

  // Default subject_id once subjects load on a fresh unsaved form
  React.useEffect(() => {
    if (!selectedDocId && subjects.length > 0 && !form.getValues("subject_id")) {
      form.setValue("subject_id", subjects[0]!.id);
    }
  }, [selectedDocId, subjects, form]);

  // Hydrate form & right-panel content whenever an existing document loads
  const hydratedDocIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!activeDoc) return;
    if (hydratedDocIdRef.current === `${activeDoc.id}:${activeDoc.updated_at}`) {
      return;
    }
    hydratedDocIdRef.current = `${activeDoc.id}:${activeDoc.updated_at}`;

    const parsedFacility = parseFacilityContext(activeDoc.facility_context);
    form.reset({
      doc_type: activeDoc.doc_type,
      title: activeDoc.title,
      subject_id: activeDoc.subject_id,
      grade_phase: activeDoc.grade_phase,
      grade_level: activeDoc.content_json.grade_level ?? "",
      cp_reference_id: activeDoc.cp_reference_id,
      cp_text: activeDoc.cp_reference?.cp_text ?? activeDoc.content_json.cp_summary ?? "",
      parent_doc_id: activeDoc.parent_doc_id,
      topic: activeDoc.content_json.topic ?? activeDoc.title,
      effective_weeks: activeDoc.effective_weeks,
      jp_per_week: activeDoc.jp_per_week,
      pedagogy_model: activeDoc.pedagogy_model,
      graduate_dimensions:
        activeDoc.graduate_dimensions.length > 0
          ? activeDoc.graduate_dimensions
          : ["PENALARAN_KRITIS"],
      facility_presets: parsedFacility.presets,
      facility_notes: parsedFacility.notes,
      visibility: activeDoc.visibility,
    });
    setContentState(normalizeContentJsonForEditing(activeDoc.content_json));
    setIdempotencyKey(crypto.randomUUID());
    setMobilePanel("editor");
  }, [activeDoc, form]);

  const selectedSubject = React.useMemo(
    () => subjects.find((s) => s.id === watchedSubjectId) ?? null,
    [subjects, watchedSubjectId]
  );

  // Auto-fetch CP 13/2025 references based on Subject & Phase (0 AI quota)
  const cpQuery = useQuery({
    queryKey: ["cp-references-autofill", watchedPhase, selectedSubject?.name ?? ""],
    queryFn: () => {
      const params = new URLSearchParams();
      if (watchedPhase) params.set("phase", watchedPhase);
      if (selectedSubject?.name) params.set("subject", selectedSubject.name);
      return fetchApiJson<CpReferencesResponse>(
        `/api/v1/curriculum/cp-references?${params.toString()}`
      );
    },
    enabled: Boolean(watchedPhase && selectedSubject?.name),
  });

  const cpMatches = React.useMemo(() => cpQuery.data?.items ?? [], [cpQuery.data?.items]);

  // Auto-fill CP when Subject/Phase yields matches on unsaved doc or when current CP id doesn't match
  React.useEffect(() => {
    if (cpMatches.length === 0) return;
    const currentId = form.getValues("cp_reference_id");
    const stillMatches = currentId && cpMatches.some((c) => c.id === currentId);
    if (!stillMatches && !selectedDocId) {
      const first = cpMatches[0]!;
      form.setValue("cp_reference_id", first.id);
      form.setValue("cp_text", first.cp_text);
      const rec = first.graduate_dimensions?.recommended_codes ?? [];
      if (rec.length > 0) {
        form.setValue("graduate_dimensions", rec);
      }
    }
  }, [cpMatches, form, selectedDocId]);

  const validParentCandidates = React.useMemo(
    () =>
      myDocs.filter(
        (doc) => doc.id !== selectedDocId && isValidParentDocCandidate(doc.doc_type, watchedDocType)
      ),
    [myDocs, selectedDocId, watchedDocType]
  );

  const deterministicTotalJp = React.useMemo(() => {
    const weeks = Number(watchedWeeks);
    const jp = Number(watchedJpPerWeek);
    if (!Number.isFinite(weeks) || !Number.isFinite(jp) || weeks < 1 || jp < 1) {
      return 0;
    }
    return Math.round(weeks) * Math.round(jp);
  }, [watchedWeeks, watchedJpPerWeek]);

  const switchRoleMutation = useMutation({
    mutationFn: () =>
      fetchApiJson<{ active_role: string }>("/api/v1/auth/switch-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "TEACHER" }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] }),
      ]);
      router.refresh();
    },
  });

  const startNewDocument = (nextType: CurriculumDocType = "RPM") => {
    hydratedDocIdRef.current = null;
    setSelectedDocId(null);
    setMobilePanel("form");
    setStatusNotice(null);
    setIdempotencyKey(crypto.randomUUID());
    const defaultSubjectId = subjects[0]?.id ?? "";
    form.reset({
      doc_type: nextType,
      title: "",
      subject_id: defaultSubjectId,
      grade_phase: "D",
      grade_level: "",
      cp_reference_id: null,
      cp_text: "",
      parent_doc_id: null,
      topic: "",
      effective_weeks: nextType === "PROTA" ? 36 : nextType === "PROMES" ? 18 : 4,
      jp_per_week: 5,
      pedagogy_model: PEDAGOGY_PRESETS[0],
      graduate_dimensions: ["PENALARAN_KRITIS", "KOLABORASI", "KOMUNIKASI"],
      facility_presets: [],
      facility_notes: "",
      visibility: "PRIVATE",
    });
    setContentState(createEmptyCurriculumContent(nextType));
    router.replace("/kurikulum/dokumen");
  };

  const selectExistingDocument = (docId: string) => {
    if (!docId) {
      startNewDocument();
      return;
    }
    setStatusNotice(null);
    hydratedDocIdRef.current = null;
    setSelectedDocId(docId);
    setMobilePanel("editor");
    router.replace(`/kurikulum/dokumen?docId=${docId}`);
  };

  const generateAiMutation = useMutation({
    mutationFn: async (values: CurriculumFormValues) => {
      const key = idempotencyKey || crypto.randomUUID();
      const facilityContext = buildFacilityContext(values.facility_presets, values.facility_notes);
      return fetchApiJson<GenerateCurriculumAiResponse>("/api/v1/curriculum/documents/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({
          subject_id: values.subject_id,
          ...(context.academic_year?.id ? { academic_year_id: context.academic_year.id } : {}),
          cp_reference_id: values.cp_reference_id || null,
          parent_doc_id: values.parent_doc_id || null,
          doc_type: values.doc_type,
          ...(values.title.trim().length >= 3 ? { title: values.title.trim() } : {}),
          grade_phase: values.grade_phase,
          ...(values.grade_level.trim() ? { grade_level: values.grade_level.trim() } : {}),
          topic: values.topic.trim(),
          ...(values.cp_text.trim() ? { cp_text: values.cp_text.trim() } : {}),
          effective_weeks: Number(values.effective_weeks),
          jp_per_week: Number(values.jp_per_week),
          pedagogy_model: values.pedagogy_model.trim(),
          graduate_dimensions: values.graduate_dimensions,
          facility_context: facilityContext,
          visibility: values.visibility,
        }),
      });
    },
    onSuccess: async (result) => {
      setIdempotencyKey(crypto.randomUUID());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] }),
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] }),
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents-recent"] }),
      ]);

      if (result.document) {
        hydratedDocIdRef.current = null;
        setSelectedDocId(result.document.id);
        queryClient.setQueryData<CurriculumDocumentDetailResponse>(
          ["curriculum-document", result.document.id],
          {
            document: result.document,
            school: result.school ?? {
              tenant_id: context.tenant.id,
              school_name: context.tenant.name,
              institution_type: context.tenant.institution_type,
              npsn: context.tenant.npsn,
              address: context.tenant.address,
              principal_name: context.tenant.principal_name,
              principal_nip: context.tenant.principal_nip,
              letterhead_logo_path: null,
              letterhead_logo_signed_url: null,
            },
          }
        );
        router.replace(`/kurikulum/dokumen?docId=${result.document.id}`);
      }

      const scrubNote =
        result.pii_scrubbed_count > 0
          ? ` (${result.pii_scrubbed_count} pola data pribadi disaring otomatis sebelum dikirim ke AI.)`
          : "";
      setStatusNotice({
        tone: "success",
        text: `Draf ${DOC_TYPE_SHORT_LABELS[watchedDocType]} berhasil dibuat (${result.ai_units_consumed} unit AI · sisa ${result.remaining_ai_units} unit). Harap tinjau sebelum digunakan.${scrubNote}`,
      });
      setMobilePanel("editor");
      router.refresh();
    },
    onError: async (err) => {
      const isRefunded = err instanceof ApiClientError && err.code === "AI_PROVIDER_ERROR_REFUNDED";
      setStatusNotice({
        tone: "danger",
        text:
          err instanceof ApiClientError
            ? isRefunded
              ? `${err.message} Kuota 1 unit AI tidak terpotong (dikembalikan otomatis).`
              : err.message
            : "Gagal membuat draf kurikulum dengan AI.",
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-tenant-context"] }),
      ]);
    },
  });

  const saveDocumentMutation = useMutation({
    mutationFn: async (values: CurriculumFormValues) => {
      const cleanTitle =
        values.title.trim().length >= 3
          ? values.title.trim()
          : `${DOC_TYPE_SHORT_LABELS[values.doc_type]} — ${values.topic.trim() || selectedSubject?.name || "Kurikulum 13/2025"}`;
      const facilityContext = buildFacilityContext(values.facility_presets, values.facility_notes);
      const preparedContent = prepareContentForSubmit(
        contentState,
        values.doc_type,
        Number(values.jp_per_week),
        values.topic,
        values.cp_text
      );

      if (selectedDocId) {
        return fetchApiJson<CurriculumDocumentDetailResponse>(
          `/api/v1/curriculum/documents/${selectedDocId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              subject_id: values.subject_id,
              cp_reference_id: values.cp_reference_id || null,
              parent_doc_id: values.parent_doc_id || null,
              doc_type: values.doc_type,
              title: cleanTitle,
              grade_phase: values.grade_phase,
              effective_weeks: Number(values.effective_weeks),
              jp_per_week: Number(values.jp_per_week),
              pedagogy_model: values.pedagogy_model.trim(),
              graduate_dimensions: values.graduate_dimensions,
              facility_context: facilityContext,
              content_json: preparedContent,
              visibility: values.visibility,
            }),
          }
        );
      }

      return fetchApiJson<CurriculumDocumentDetailResponse>("/api/v1/curriculum/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(context.academic_year?.id ? { academic_year_id: context.academic_year.id } : {}),
          subject_id: values.subject_id,
          cp_reference_id: values.cp_reference_id || null,
          parent_doc_id: values.parent_doc_id || null,
          doc_type: values.doc_type,
          title: cleanTitle,
          grade_phase: values.grade_phase,
          effective_weeks: Number(values.effective_weeks),
          jp_per_week: Number(values.jp_per_week),
          pedagogy_model: values.pedagogy_model.trim(),
          graduate_dimensions: values.graduate_dimensions,
          facility_context: facilityContext,
          content_json: preparedContent,
          visibility: values.visibility,
        }),
      });
    },
    onSuccess: async (result) => {
      hydratedDocIdRef.current = null;
      setSelectedDocId(result.document.id);
      queryClient.setQueryData(["curriculum-document", result.document.id], result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] }),
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents-recent"] }),
      ]);
      setStatusNotice({
        tone: "success",
        text: `Dokumen "${result.document.title}" berhasil disimpan (${result.document.total_jp} JP).`,
      });
      router.replace(`/kurikulum/dokumen?docId=${result.document.id}`);
    },
    onError: (err) => {
      setStatusNotice({
        tone: "danger",
        text: err instanceof ApiClientError ? err.message : "Gagal menyimpan dokumen kurikulum.",
      });
    },
  });

  const markReviewedMutation = useMutation({
    mutationFn: async () => {
      if (!selectedDocId) throw new Error("Dokumen belum disimpan.");
      return fetchApiJson<CurriculumDocumentDetailResponse>(
        `/api/v1/curriculum/documents/${selectedDocId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewed_by_teacher: true }),
        }
      );
    },
    onSuccess: async (result) => {
      hydratedDocIdRef.current = null;
      queryClient.setQueryData(["curriculum-document", result.document.id], result);
      await queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] });
      setStatusNotice({
        tone: "success",
        text: "Dokumen telah ditandai sudah ditinjau oleh guru.",
      });
    },
    onError: (err) => {
      setStatusNotice({
        tone: "danger",
        text: err instanceof ApiClientError ? err.message : "Gagal menandai dokumen.",
      });
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: async (nextVisibility: VisibilityScope) => {
      if (!selectedDocId) return null;
      return fetchApiJson<CurriculumDocumentDetailResponse>(
        `/api/v1/curriculum/documents/${selectedDocId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ visibility: nextVisibility }),
        }
      );
    },
    onSuccess: async (result, nextVisibility) => {
      form.setValue("visibility", nextVisibility);
      if (result) {
        hydratedDocIdRef.current = null;
        queryClient.setQueryData(["curriculum-document", result.document.id], result);
        await queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] });
      }
      setStatusNotice({
        tone: "info",
        text:
          nextVisibility === "SHARED_LIBRARY"
            ? "Dokumen dibagikan ke Pustaka Bersama Sekolah."
            : "Visibilitas dokumen diubah menjadi Pribadi.",
      });
    },
    onError: (err) => {
      setStatusNotice({
        tone: "danger",
        text: err instanceof ApiClientError ? err.message : "Gagal mengubah visibilitas dokumen.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!selectedDocId) throw new Error("Dokumen tidak dipilih.");
      return fetchApiJson<{ deleted_id: string }>(`/api/v1/curriculum/documents/${selectedDocId}`, {
        method: "DELETE",
      });
    },
    onSuccess: async () => {
      setDeleteDialogOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] }),
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents-recent"] }),
      ]);
      startNewDocument("RPM");
      setStatusNotice({
        tone: "info",
        text: "Dokumen kurikulum berhasil dihapus.",
      });
    },
    onError: (err) => {
      setDeleteDialogOpen(false);
      setStatusNotice({
        tone: "danger",
        text: err instanceof ApiClientError ? err.message : "Gagal menghapus dokumen kurikulum.",
      });
    },
  });

  const handleGenerateAi = form.handleSubmit((values) => {
    if (!values.topic.trim()) {
      form.setError("topic", { message: "Topik / materi pokok wajib diisi untuk generator AI." });
      return;
    }
    if (Number(values.jp_per_week) > 20) {
      form.setError("jp_per_week", {
        message: "Generator AI mendukung maksimal 20 JP per pekan.",
      });
      return;
    }
    setStatusNotice(null);
    generateAiMutation.mutate(values);
  });

  const handleManualSave = form.handleSubmit((values) => {
    if (!values.title.trim() && !values.topic.trim()) {
      form.setError("title", { message: "Judul dokumen minimal 3 karakter." });
      return;
    }
    setStatusNotice(null);
    saveDocumentMutation.mutate(values);
  });

  const handleExport = async (format: "docx" | "pdf") => {
    if (!selectedDocId) return;
    setExportingFormat(format);
    setStatusNotice(null);
    try {
      await downloadCurriculumDocumentExport(
        selectedDocId,
        format,
        activeDoc?.title || watchedTitle || "dokumen-kurikulum"
      );
    } catch (err) {
      setStatusNotice({
        tone: "danger",
        text:
          err instanceof ApiClientError
            ? err.message
            : `Gagal mengekspor dokumen ke ${format.toUpperCase()}.`,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const toggleDimension = (code: GraduateDimensionCode) => {
    if (!canEditDoc) return;
    const current = form.getValues("graduate_dimensions");
    if (current.includes(code)) {
      if (current.length <= 1) return;
      form.setValue(
        "graduate_dimensions",
        current.filter((item) => item !== code),
        { shouldValidate: true }
      );
    } else {
      form.setValue("graduate_dimensions", [...current, code], { shouldValidate: true });
    }
    setIdempotencyKey(crypto.randomUUID());
  };

  const toggleFacilityPreset = (preset: string) => {
    if (!canEditDoc) return;
    const current = form.getValues("facility_presets");
    if (current.includes(preset)) {
      form.setValue(
        "facility_presets",
        current.filter((item) => item !== preset)
      );
    } else {
      form.setValue("facility_presets", [...current, preset]);
    }
    setIdempotencyKey(crypto.randomUUID());
  };

  const aiBalance = context.subscription?.ai_units_balance ?? 0;
  const aiMonthly = context.subscription?.monthly_ai_units ?? 0;
  const isBusy =
    generateAiMutation.isPending ||
    saveDocumentMutation.isPending ||
    markReviewedMutation.isPending ||
    deleteMutation.isPending;

  return (
    <div className="flex flex-col gap-5">
      {/* Role Notice if not active TEACHER */}
      {!isTeacher && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="text-[13px] leading-5">
              Peran aktif Anda saat ini adalah{" "}
              <strong>{ROLE_LABELS[context.user.active_role]}</strong>. Pembuatan dan penyuntingan
              dokumen kurikulum memerlukan peran <strong>Guru</strong>.
            </p>
          </div>
          {canSwitchToTeacher && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={switchRoleMutation.isPending}
              onClick={() => switchRoleMutation.mutate()}
            >
              {switchRoleMutation.isPending ? "Mengalihkan..." : "Beralih ke Peran Guru"}
            </Button>
          )}
        </aside>
      )}

      {/* Document Selector Strip */}
      <section
        aria-label="Pilih atau buat dokumen kurikulum"
        className="border-hairline bg-elevated flex flex-col justify-between gap-3 rounded-lg border p-4 lg:flex-row lg:items-center"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <Label htmlFor="curriculum-doc-selector" className="shrink-0 text-xs font-semibold">
            Dokumen Tersimpan ({myDocs.length}):
          </Label>
          <div className="min-w-0 flex-1">
            <Select
              id="curriculum-doc-selector"
              value={selectedDocId ?? ""}
              onChange={(e) => selectExistingDocument(e.target.value)}
            >
              <option value="">+ Buat Dokumen Baru (Draft Kosong)</option>
              {myDocs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  [{DOC_TYPE_SHORT_LABELS[doc.doc_type]}] {doc.title} — {doc.subject_name} (Fase{" "}
                  {doc.grade_phase} · {doc.total_jp} JP)
                </option>
              ))}
            </Select>
          </div>
        </div>

        {isTeacher && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => startNewDocument(watchedDocType)}
            className="shrink-0"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            <span>Dokumen Baru</span>
          </Button>
        )}
      </section>

      {/* Top Action Sub-Bar matching Stitch SCR-04 */}
      <section className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-text-primary flex min-w-0 items-center gap-1.5 text-lg font-semibold">
            <span className="text-text-secondary shrink-0 font-normal">Dokumen Saya /</span>
            <span className="truncate">
              {activeDoc?.title || watchedTitle.trim() || "Dokumen Kurikulum Baru"}
            </span>
          </h1>

          {/* Visibility Segmented Pill */}
          <div
            role="group"
            aria-label="Visibilitas dokumen"
            className="border-hairline bg-subtle inline-flex items-center rounded-full border p-0.5"
          >
            <button
              type="button"
              disabled={!canEditDoc || visibilityMutation.isPending}
              onClick={() => {
                if (selectedDocId) {
                  visibilityMutation.mutate("PRIVATE");
                } else {
                  form.setValue("visibility", "PRIVATE");
                }
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                watchedVisibility === "PRIVATE"
                  ? "border-hairline bg-elevated text-text-primary border font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Pribadi
            </button>
            <button
              type="button"
              disabled={!canEditDoc || visibilityMutation.isPending}
              onClick={() => {
                if (selectedDocId) {
                  visibilityMutation.mutate("SHARED_LIBRARY");
                } else {
                  form.setValue("visibility", "SHARED_LIBRARY");
                }
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                watchedVisibility === "SHARED_LIBRARY"
                  ? "border-hairline bg-elevated text-brand border font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              Bagikan ke Pustaka Bersama
            </button>
          </div>

          {activeDoc && (
            <span className="text-text-secondary text-xs tabular-nums">
              Diubah {formatIndonesianDateTime(activeDoc.updated_at)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!selectedDocId || exportingFormat !== null}
            onClick={() => void handleExport("docx")}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "docx" ? "Mengunduh..." : "Unduh Word (.docx)"}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!selectedDocId || exportingFormat !== null}
            onClick={() => void handleExport("pdf")}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{exportingFormat === "pdf" ? "Mengunduh..." : "Unduh PDF Berkop"}</span>
          </Button>
          {canEditDoc && (
            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleManualSave()}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>
                {saveDocumentMutation.isPending
                  ? "Menyimpan..."
                  : selectedDocId
                    ? "Simpan Perubahan"
                    : "Simpan Manual"}
              </span>
            </Button>
          )}
          {selectedDocId && canEditDoc && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              aria-label="Hapus dokumen kurikulum"
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </section>

      {/* Feedback Banner */}
      {statusNotice && (
        <div
          role={statusNotice.tone === "danger" ? "alert" : "status"}
          className={`border-hairline flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            statusNotice.tone === "success"
              ? "bg-success-bg text-success-fg"
              : statusNotice.tone === "danger"
                ? "bg-danger-bg text-danger-fg"
                : "bg-info-bg text-info-fg"
          }`}
        >
          {statusNotice.tone === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{statusNotice.text}</span>
        </div>
      )}

      {/* Segmented Mobile Toggle (<lg) */}
      <div
        role="tablist"
        aria-label="Panel editor kurikulum"
        className="border-hairline bg-subtle grid grid-cols-2 gap-1 rounded-lg border p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePanel === "form"}
          onClick={() => setMobilePanel("form")}
          className={`min-h-11 rounded-md px-3 text-xs font-semibold transition-colors duration-150 ${
            mobilePanel === "form"
              ? "border-hairline bg-elevated text-brand border"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          Form Pengaturan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePanel === "editor"}
          onClick={() => setMobilePanel("editor")}
          className={`min-h-11 rounded-md px-3 text-xs font-semibold transition-colors duration-150 ${
            mobilePanel === "editor"
              ? "border-hairline bg-elevated text-brand border"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          Editor Dokumen
        </button>
      </div>

      {/* Split-View Workspace (Left 38% Guided Form | Right 62% Structured Editor) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[38fr_62fr]">
        {/* Left Panel: Parameter Kurikulum 13/2025 */}
        <aside
          className={`border-hairline bg-elevated flex-col overflow-hidden rounded-lg border ${
            mobilePanel === "form" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="border-hairline border-b px-5 py-4">
            <h2 className="text-text-primary text-base font-semibold">
              Parameter Kurikulum 13/2025
            </h2>
            <p className="text-text-secondary mt-0.5 text-xs">
              Lengkapi parameter mata pelajaran, fase, CP, dan 8 Dimensi Profil Lulusan.
            </p>
          </div>

          <form onSubmit={handleGenerateAi} className="flex flex-col">
            <div className="flex flex-col gap-4 p-5">
              {/* Format Dokumen */}
              <div className="flex flex-col gap-1.5">
                <Label>Format Dokumen</Label>
                <div className="border-hairline bg-subtle grid grid-cols-3 gap-1 rounded-md border p-1">
                  {CURRICULUM_DOC_TYPES.map((type) => {
                    const isSelected = watchedDocType === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={!canEditDoc}
                        onClick={() => {
                          form.setValue("doc_type", type);
                          form.setValue("parent_doc_id", null);
                          setIdempotencyKey(crypto.randomUUID());
                          if (
                            (type === "PROTA" || type === "PROMES") &&
                            !contentState.prota_promes
                          ) {
                            setContentState((prev) => ({
                              ...prev,
                              prota_promes: createEmptyCurriculumContent(type).prota_promes,
                            }));
                          } else if (type === "ATP" && !contentState.atp) {
                            setContentState((prev) => ({
                              ...prev,
                              atp: createEmptyCurriculumContent(type).atp,
                            }));
                          }
                        }}
                        title={DOC_TYPE_LABELS[type]}
                        className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                          isSelected
                            ? "bg-brand text-primary-foreground font-semibold"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {DOC_TYPE_SHORT_LABELS[type]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Parent Document Linking (Prota -> Promes -> ATP -> RPM -> LKPD) */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="curr-parent-doc">Tautkan Dokumen Induk (Opsional)</Label>
                <Select
                  id="curr-parent-doc"
                  disabled={!canEditDoc}
                  value={form.watch("parent_doc_id") ?? ""}
                  onChange={(e) => {
                    form.setValue("parent_doc_id", e.target.value || null);
                    setIdempotencyKey(crypto.randomUUID());
                  }}
                >
                  <option value="">Tanpa dokumen induk</option>
                  {validParentCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      [{DOC_TYPE_SHORT_LABELS[candidate.doc_type]}] {candidate.title}
                    </option>
                  ))}
                </Select>
                <p className="text-text-secondary text-[11px]">
                  Alur berjenjang: Prota → Promes → ATP → RPM / Modul Ajar → LKPD.
                </p>
              </div>

              {/* Judul Dokumen */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="curr-title">Judul Dokumen</Label>
                <Input
                  id="curr-title"
                  disabled={!canEditDoc}
                  placeholder="Otomatis dari topik jika dikosongkan saat AI"
                  {...form.register("title")}
                />
                {form.formState.errors.title && (
                  <p className="text-danger-fg text-xs">{form.formState.errors.title.message}</p>
                )}
              </div>

              {/* Mapel & Fase */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="curr-subject">Mata Pelajaran</Label>
                  <Select
                    id="curr-subject"
                    disabled={!canEditDoc}
                    aria-invalid={Boolean(form.formState.errors.subject_id)}
                    value={watchedSubjectId}
                    onChange={(e) => {
                      form.setValue("subject_id", e.target.value, { shouldValidate: true });
                      form.setValue("cp_reference_id", null);
                      setIdempotencyKey(crypto.randomUUID());
                    }}
                  >
                    <option value="">Pilih Mata Pelajaran</option>
                    {subjects.map((subj) => (
                      <option key={subj.id} value={subj.id}>
                        {subj.name}
                      </option>
                    ))}
                  </Select>
                  {form.formState.errors.subject_id && (
                    <p className="text-danger-fg text-xs">
                      {form.formState.errors.subject_id.message}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="curr-phase">Jenjang &amp; Fase</Label>
                  <Select
                    id="curr-phase"
                    disabled={!canEditDoc}
                    value={watchedPhase}
                    onChange={(e) => {
                      form.setValue("grade_phase", e.target.value as CurriculumPhase, {
                        shouldValidate: true,
                      });
                      form.setValue("cp_reference_id", null);
                      setIdempotencyKey(crypto.randomUUID());
                    }}
                  >
                    {CURRICULUM_PHASES.map((phase) => (
                      <option key={phase} value={phase}>
                        {PHASE_LABELS[phase]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Kelas (opsional) */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="curr-grade-level">Kelas / Tingkat (Opsional)</Label>
                <Input
                  id="curr-grade-level"
                  disabled={!canEditDoc}
                  placeholder="Mis. Kelas VIII, Kelas X, atau Fase D"
                  {...form.register("grade_level")}
                />
              </div>

              {/* Auto-filled CP 13/2025 Reference Box */}
              <div className="border-hairline bg-info-bg flex flex-col gap-2 rounded-md border p-3">
                <div className="text-info-fg flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>CP Resmi Permendikdasmen 13/2025 (0 Kuota AI)</span>
                  </span>
                  {cpQuery.isFetching && (
                    <span className="text-[11px] font-normal">Mencari...</span>
                  )}
                </div>

                {cpMatches.length > 0 && (
                  <Select
                    aria-label="Pilih elemen Capaian Pembelajaran"
                    disabled={!canEditDoc}
                    value={watchedCpRefId ?? ""}
                    onChange={(e) => {
                      const picked = cpMatches.find((c) => c.id === e.target.value) ?? null;
                      form.setValue("cp_reference_id", picked?.id ?? null);
                      if (picked) {
                        form.setValue("cp_text", picked.cp_text);
                        const rec = picked.graduate_dimensions?.recommended_codes ?? [];
                        if (rec.length > 0) {
                          form.setValue("graduate_dimensions", rec);
                        }
                      }
                      setIdempotencyKey(crypto.randomUUID());
                    }}
                    className="h-9 text-xs"
                  >
                    <option value="">-- Pilih Elemen CP Resmi --</option>
                    {cpMatches.map((cp) => (
                      <option key={cp.id} value={cp.id}>
                        [{cp.education_level} · Fase {cp.phase}] {cp.element_name}
                      </option>
                    ))}
                  </Select>
                )}

                <Textarea
                  aria-label="Teks Capaian Pembelajaran"
                  disabled={!canEditDoc}
                  className="bg-elevated min-h-[76px] text-xs leading-5"
                  placeholder={
                    cpMatches.length === 0
                      ? "Belum ada CP otomatis untuk mapel ini — ketik ringkasan CP secara manual."
                      : "Teks Capaian Pembelajaran..."
                  }
                  {...form.register("cp_text")}
                />
              </div>

              {/* Topik / Materi Pokok */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="curr-topic">Topik / Materi Pokok</Label>
                <Input
                  id="curr-topic"
                  disabled={!canEditDoc}
                  aria-invalid={Boolean(form.formState.errors.topic)}
                  placeholder="Mis. Getaran, Gelombang, dan Bunyi"
                  {...form.register("topic", {
                    onChange: () => setIdempotencyKey(crypto.randomUUID()),
                  })}
                />
                {form.formState.errors.topic && (
                  <p className="text-danger-fg text-xs">{form.formState.errors.topic.message}</p>
                )}
              </div>

              {/* Effective Weeks + JP/Week -> Deterministic Total JP Preview */}
              <div className="grid grid-cols-3 items-end gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="curr-weeks" className="text-xs">
                    Minggu Efektif
                  </Label>
                  <Input
                    id="curr-weeks"
                    type="number"
                    min={1}
                    max={52}
                    disabled={!canEditDoc}
                    className="tabular-nums"
                    {...form.register("effective_weeks", {
                      onChange: () => setIdempotencyKey(crypto.randomUUID()),
                    })}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="curr-jp" className="text-xs">
                    JP per Pekan
                  </Label>
                  <Input
                    id="curr-jp"
                    type="number"
                    min={1}
                    max={40}
                    disabled={!canEditDoc}
                    className="tabular-nums"
                    {...form.register("jp_per_week", {
                      onChange: () => setIdempotencyKey(crypto.randomUUID()),
                    })}
                  />
                </div>
                <div
                  aria-live="polite"
                  className="border-hairline bg-brand-tint text-brand-on-tint flex h-10 items-center justify-center rounded-md border px-2 text-xs font-semibold tabular-nums"
                >
                  Total: {deterministicTotalJp} JP
                </div>
              </div>
              {(form.formState.errors.effective_weeks || form.formState.errors.jp_per_week) && (
                <p className="text-danger-fg text-xs">
                  {form.formState.errors.effective_weeks?.message ??
                    form.formState.errors.jp_per_week?.message}
                </p>
              )}

              {/* 8 Dimensi Profil Lulusan Chips */}
              <div className="flex flex-col gap-2">
                <Label>Dimensi Profil Lulusan (8 Dimensi)</Label>
                <div className="flex flex-wrap gap-1.5">
                  {OFFICIAL_GRADUATE_DIMENSIONS.map((dim) => {
                    const active = watchedDimensions.includes(dim.code);
                    return (
                      <button
                        key={dim.code}
                        type="button"
                        disabled={!canEditDoc}
                        aria-pressed={active}
                        onClick={() => toggleDimension(dim.code)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-brand bg-brand text-primary-foreground"
                            : "border-hairline bg-subtle text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {active && <Check className="h-3 w-3" aria-hidden="true" />}
                        <span>{dim.label}</span>
                      </button>
                    );
                  })}
                </div>
                {form.formState.errors.graduate_dimensions && (
                  <p className="text-danger-fg text-xs">
                    {form.formState.errors.graduate_dimensions.message}
                  </p>
                )}
              </div>

              {/* Praktik Pedagogis */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="curr-pedagogy">Praktik Pedagogis</Label>
                <Select
                  id="curr-pedagogy"
                  disabled={!canEditDoc}
                  value={form.watch("pedagogy_model")}
                  onChange={(e) => {
                    form.setValue("pedagogy_model", e.target.value, { shouldValidate: true });
                    setIdempotencyKey(crypto.randomUUID());
                  }}
                >
                  {PEDAGOGY_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                  {!(PEDAGOGY_PRESETS as readonly string[]).includes(
                    form.watch("pedagogy_model")
                  ) && (
                    <option value={form.watch("pedagogy_model")}>
                      {form.watch("pedagogy_model")}
                    </option>
                  )}
                </Select>
              </div>

              {/* Penyesuaian Kondisi Kelas */}
              <div className="flex flex-col gap-2">
                <Label>Penyesuaian Kondisi Kelas</Label>
                <div className="flex flex-col gap-2">
                  {FACILITY_PRESETS.map((preset) => {
                    const checked = watchedFacilityPresets.includes(preset);
                    return (
                      <label
                        key={preset}
                        className="text-text-primary inline-flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <Checkbox
                          disabled={!canEditDoc}
                          checked={checked}
                          onChange={() => toggleFacilityPreset(preset)}
                        />
                        <span>{preset}</span>
                      </label>
                    );
                  })}
                </div>
                <Input
                  disabled={!canEditDoc}
                  placeholder="Catatan kondisi kelas lain (opsional)..."
                  {...form.register("facility_notes")}
                />
              </div>
            </div>

            {/* Sticky Left Panel Footer: AI Cost Badge + Generate Button */}
            <footer className="border-hairline bg-subtle flex flex-col gap-2.5 border-t px-5 py-4">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-text-secondary font-medium">
                  Biaya: <strong className="text-text-primary">1 unit AI</strong>
                </span>
                <Badge variant={aiBalance >= 1 ? "brand" : "danger"} className="tabular-nums">
                  Sisa {aiBalance}/{aiMonthly} AI
                </Badge>
              </div>

              {aiBalance < 1 && (
                <p className="text-danger-fg text-xs font-medium">
                  Kuota AI sekolah habis. Anda tetap dapat menyusun &amp; menyimpan dokumen secara
                  manual (0 unit AI).
                </p>
              )}

              <Button
                type="submit"
                disabled={!canEditDoc || aiBalance < 1 || isBusy}
                className="w-full"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {generateAiMutation.isPending
                    ? "Menyusun Draf AI..."
                    : "Buat / Perbarui Draf dengan AI"}
                </span>
              </Button>
            </footer>
          </form>
        </aside>

        {/* Right Panel: Structured Document Editor */}
        <div className={mobilePanel === "editor" ? "block min-w-0" : "hidden min-w-0 lg:block"}>
          <CurriculumContentEditor
            docType={watchedDocType}
            content={contentState}
            onChange={setContentState}
            readOnly={!canEditDoc}
            isGeneratingAi={generateAiMutation.isPending}
            jpPerWeek={Number(watchedJpPerWeek) || 1}
            effectiveWeeks={Number(watchedWeeks) || 1}
            totalJp={deterministicTotalJp}
            schoolName={activeDocQuery.data?.school.school_name ?? context.tenant.name}
            academicYearLabel={
              activeDoc?.academic_year_label ?? context.academic_year?.label ?? "2026/2027"
            }
            isAiDraft={activeDoc?.is_ai_draft ?? false}
            reviewedByTeacher={activeDoc?.reviewed_by_teacher ?? false}
            hasExistingDoc={Boolean(selectedDocId && activeDoc)}
            isMarkingReviewed={markReviewedMutation.isPending}
            onMarkReviewed={() => markReviewedMutation.mutate()}
            parentDoc={activeDoc?.parent_doc}
            childDocs={activeDoc?.child_docs}
            onSelectLinkedDoc={selectExistingDocument}
          />
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Dokumen Kurikulum?</DialogTitle>
            <DialogDescription>
              Dokumen <strong>{activeDoc?.title}</strong> akan dihapus permanen. Tautan dari dokumen
              turunan (jika ada) akan dilepaskan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Ya, Hapus Dokumen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
