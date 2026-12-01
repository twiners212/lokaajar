"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  Filter,
  Info,
  Library,
  Search,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CURRICULUM_DOC_TYPES,
  CURRICULUM_PHASES,
  OFFICIAL_GRADUATE_DIMENSIONS,
  type GraduateDimensionCode,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson, ROLE_LABELS } from "../providers";
import { useStaffContext } from "../staff-shell";
import {
  DOC_TYPE_LABELS,
  DOC_TYPE_SHORT_LABELS,
  downloadCurriculumDocumentExport,
  formatIndonesianDateTime,
  MANDATORY_AI_DRAFT_BANNER_TEXT,
  PHASE_LABELS,
  stripHtmlToText,
  type CurriculumDocumentDetailResponse,
  type CurriculumDocumentListResponse,
  type CurriculumDocumentSummary,
  type SubjectOption,
} from "./types";

const DIMENSION_LABEL_BY_CODE: Record<GraduateDimensionCode, string> =
  OFFICIAL_GRADUATE_DIMENSIONS.reduce(
    (acc, item) => {
      acc[item.code] = item.label;
      return acc;
    },
    {} as Record<GraduateDimensionCode, string>
  );

/**
 * SCR-05 — Internal School Shared Curriculum Library (`FR-008`)
 * with filters, safe plain-text modal preview, and non-destructive cloning.
 */
export function SharedLibraryWorkspace() {
  const context = useStaffContext();
  const router = useRouter();
  const queryClient = useQueryClient();

  const isTeacher = context.user.active_role === "TEACHER";
  const canSwitchToTeacher = context.user.available_roles.includes("TEACHER");

  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [subjectFilter, setSubjectFilter] = React.useState("");
  const [phaseFilter, setPhaseFilter] = React.useState("");
  const [docTypeFilter, setDocTypeFilter] = React.useState("");
  const [sortOrder, setSortOrder] = React.useState<"newest" | "title">("newest");

  const [cursor, setCursor] = React.useState<string | null>(null);
  const [extraPages, setExtraPages] = React.useState<CurriculumDocumentSummary[]>([]);

  const [previewDocId, setPreviewDocId] = React.useState<string | null>(null);
  const [previewTab, setPreviewTab] = React.useState<string>("rpm");
  const [cloningDocId, setCloningDocId] = React.useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = React.useState<"docx" | "pdf" | null>(null);

  const [notice, setNotice] = React.useState<{
    tone: "success" | "danger";
    text: string;
    clonedDocId?: string;
  } | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  React.useEffect(() => {
    setCursor(null);
    setExtraPages([]);
  }, [debouncedQuery, subjectFilter, phaseFilter, docTypeFilter]);

  const subjectsQuery = useQuery({
    queryKey: ["subjects", context.tenant.id],
    queryFn: () => fetchApiJson<{ subjects: SubjectOption[] }>("/api/v1/subjects"),
  });

  const queryString = React.useMemo(() => {
    const params = new URLSearchParams();
    params.set("scope", "shared_library");
    params.set("limit", "18");
    if (subjectFilter) params.set("subject_id", subjectFilter);
    if (phaseFilter) params.set("grade_phase", phaseFilter);
    if (docTypeFilter) params.set("doc_type", docTypeFilter);
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (cursor) params.set("cursor", cursor);
    return `?${params.toString()}`;
  }, [subjectFilter, phaseFilter, docTypeFilter, debouncedQuery, cursor]);

  const listQuery = useQuery({
    queryKey: [
      "curriculum-documents",
      "shared_library",
      context.tenant.id,
      subjectFilter,
      phaseFilter,
      docTypeFilter,
      debouncedQuery,
      cursor,
    ],
    queryFn: () =>
      fetchApiJson<CurriculumDocumentListResponse>(`/api/v1/curriculum/documents${queryString}`),
  });

  React.useEffect(() => {
    if (!cursor || !listQuery.data?.documents) return;
    setExtraPages((prev) => {
      const existingIds = new Set(prev.map((d) => d.id));
      const appended = listQuery.data.documents.filter((d) => !existingIds.has(d.id));
      return appended.length > 0 ? [...prev, ...appended] : prev;
    });
  }, [cursor, listQuery.data?.documents]);

  const previewQuery = useQuery({
    queryKey: ["curriculum-document", previewDocId],
    queryFn: () =>
      fetchApiJson<CurriculumDocumentDetailResponse>(
        `/api/v1/curriculum/documents/${previewDocId}`
      ),
    enabled: Boolean(previewDocId),
  });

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

  const cloneMutation = useMutation({
    mutationFn: async (docId: string) => {
      setCloningDocId(docId);
      return fetchApiJson<CurriculumDocumentDetailResponse>(
        `/api/v1/curriculum/documents/${docId}/clone`,
        { method: "POST" }
      );
    },
    onSuccess: async (result) => {
      setCloningDocId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents"] }),
        queryClient.invalidateQueries({ queryKey: ["curriculum-documents-recent"] }),
      ]);
      setNotice({
        tone: "success",
        text: `Berhasil menyalin "${result.document.title}" ke Dokumen Saya tanpa mengubah dokumen asli.`,
        clonedDocId: result.document.id,
      });
    },
    onError: (err) => {
      setCloningDocId(null);
      setNotice({
        tone: "danger",
        text:
          err instanceof ApiClientError ? err.message : "Gagal menyalin dokumen ke Dokumen Saya.",
      });
    },
  });

  const subjects = subjectsQuery.data?.subjects ?? [];
  const rawDocs = React.useMemo(() => {
    if (!cursor) {
      return listQuery.data?.documents ?? [];
    }
    return extraPages;
  }, [cursor, listQuery.data?.documents, extraPages]);

  const displayedDocs = React.useMemo(() => {
    const items = [...rawDocs];
    if (sortOrder === "title") {
      items.sort((a, b) => a.title.localeCompare(b.title, "id"));
    } else {
      items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }
    return items;
  }, [rawDocs, sortOrder]);

  const previewDoc = previewQuery.data?.document ?? null;
  const totalCount = listQuery.data?.total ?? displayedDocs.length;
  const nextCursor = listQuery.data?.next_cursor ?? null;

  const handleExportPreview = async (format: "docx" | "pdf") => {
    if (!previewDoc) return;
    setExportingFormat(format);
    try {
      await downloadCurriculumDocumentExport(previewDoc.id, format, previewDoc.title);
    } catch (err) {
      setNotice({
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

  return (
    <div className="flex flex-col gap-6">
      {/* Header Row */}
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Pustaka Bersama Sekolah
          </h1>
          <Badge variant="info">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Internal {context.tenant.name}</span>
          </Badge>
        </div>
        <p className="text-text-secondary text-sm leading-6">
          Salin perangkat ajar dari rekan guru sejawat ke Dokumen Saya untuk disesuaikan tanpa
          mengubah dokumen asli.
        </p>
      </header>

      {/* Role Switch Notice for Non-Teacher Role */}
      {!isTeacher && (
        <aside
          role="status"
          className="border-hairline bg-info-bg text-info-fg flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="text-[13px] leading-5">
              Anda masuk sebagai <strong>{ROLE_LABELS[context.user.active_role]}</strong>. Anda
              dapat melihat pratinjau &amp; mengunduh dokumen, namun aksi{" "}
              <strong>Salin ke Dokumen Saya</strong> memerlukan peran <strong>Guru</strong>.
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

      {/* Clone / Action Notice */}
      {notice && (
        <div
          role={notice.tone === "danger" ? "alert" : "status"}
          className={`border-hairline flex flex-col justify-between gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center ${
            notice.tone === "success"
              ? "bg-success-bg text-success-fg"
              : "bg-danger-bg text-danger-fg"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {notice.tone === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </div>
          {notice.clonedDocId && (
            <Link
              href={`/kurikulum/dokumen?docId=${notice.clonedDocId}`}
              className="border-hairline bg-elevated text-brand hover:bg-subtle inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Buka di Dokumen Saya</span>
            </Link>
          )}
        </div>
      )}

      {/* Filter Toolbar */}
      <section
        aria-label="Filter pustaka bersama"
        className="border-hairline bg-elevated flex flex-col items-stretch gap-3 rounded-lg border p-4 lg:flex-row lg:items-center"
      >
        <div className="relative flex-1">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Cari judul dokumen di Pustaka Bersama"
            placeholder="Cari judul topik atau perangkat ajar..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="lg:w-44">
            <Select
              aria-label="Filter mata pelajaran"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
            >
              <option value="">Semua Mapel</option>
              {subjects.map((subj) => (
                <option key={subj.id} value={subj.id}>
                  {subj.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:w-44">
            <Select
              aria-label="Filter fase"
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
            >
              <option value="">Semua Fase (A–F)</option>
              {CURRICULUM_PHASES.map((phase) => (
                <option key={phase} value={phase}>
                  {PHASE_LABELS[phase]}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:w-40">
            <Select
              aria-label="Filter jenis dokumen"
              value={docTypeFilter}
              onChange={(e) => setDocTypeFilter(e.target.value)}
            >
              <option value="">Semua Jenis</option>
              {CURRICULUM_DOC_TYPES.map((type) => (
                <option key={type} value={type}>
                  {DOC_TYPE_SHORT_LABELS[type]}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:w-36">
            <Select
              aria-label="Urutkan daftar dokumen"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "newest" | "title")}
            >
              <option value="newest">Terbaru</option>
              <option value="title">Judul A–Z</option>
            </Select>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchInput("");
              setDebouncedQuery("");
              setSubjectFilter("");
              setPhaseFilter("");
              setDocTypeFilter("");
              setSortOrder("newest");
            }}
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </Button>
        </div>
      </section>

      {/* Result Count */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-text-secondary text-xs font-medium tabular-nums">
          {listQuery.isLoading
            ? "Memuat Pustaka Bersama..."
            : `Menampilkan ${displayedDocs.length} dari ${totalCount} perangkat ajar bersama`}
        </p>
      </div>

      {/* Error State */}
      {listQuery.isError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {listQuery.error instanceof ApiClientError
            ? listQuery.error.message
            : "Gagal memuat Pustaka Bersama Sekolah."}
        </div>
      )}

      {/* Empty State */}
      {!listQuery.isLoading && !listQuery.isError && displayedDocs.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <Library className="text-text-secondary h-9 w-9" aria-hidden="true" />
            <p className="text-text-primary text-sm font-semibold">
              Belum ada perangkat ajar yang dibagikan sesuai filter
            </p>
            <p className="text-text-secondary max-w-md text-xs leading-5">
              Guru dapat membagikan Prota, Promes, ATP, RPM/Modul Ajar, atau LKPD dari halaman{" "}
              <Link href="/kurikulum/dokumen" className="text-brand font-semibold hover:underline">
                Dokumen Saya
              </Link>{" "}
              dengan memilih visibilitas &ldquo;Bagikan ke Pustaka Bersama&rdquo;.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Document Cards Grid */}
      {displayedDocs.length > 0 && (
        <section
          aria-label="Daftar dokumen Pustaka Bersama"
          className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 lg:grid-cols-3"
        >
          {displayedDocs.map((doc) => (
            <Card key={doc.id} className="flex h-full flex-col justify-between">
              <CardHeader className="flex flex-col gap-3 p-5 pb-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="brand">
                    {DOC_TYPE_SHORT_LABELS[doc.doc_type]} · Fase {doc.grade_phase}
                  </Badge>
                  <Badge variant="default">{doc.subject_name}</Badge>
                  <Badge variant="outline" className="tabular-nums">
                    {doc.total_jp} JP
                  </Badge>
                </div>

                <h2 className="text-text-primary text-base leading-6 font-semibold">{doc.title}</h2>

                <div className="text-text-secondary flex flex-col gap-1 text-xs tabular-nums">
                  <span>Oleh {doc.author_name}</span>
                  <span>
                    Diubah {formatIndonesianDateTime(doc.updated_at)} · TA {doc.academic_year_label}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {doc.reviewed_by_teacher ? (
                    <Badge variant="success">Sudah Ditinjau Guru</Badge>
                  ) : doc.is_ai_draft ? (
                    <Badge variant="warning">Draf AI (Perlu Tinjauan)</Badge>
                  ) : (
                    <Badge variant="outline">Manual</Badge>
                  )}
                </div>
              </CardHeader>

              <CardFooter className="border-hairline flex items-center justify-between gap-2 border-t p-4 pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPreviewTab("rpm");
                    setPreviewDocId(doc.id);
                  }}
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Pratinjau</span>
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!isTeacher || cloningDocId === doc.id}
                  onClick={() => cloneMutation.mutate(doc.id)}
                  className="border-brand text-brand hover:bg-brand-tint"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{cloningDocId === doc.id ? "Menyalin..." : "Salin ke Dokumen Saya"}</span>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </section>
      )}

      {/* Load More Pagination */}
      {nextCursor && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="secondary"
            disabled={listQuery.isFetching}
            onClick={() => setCursor(nextCursor)}
          >
            {listQuery.isFetching ? "Memuat..." : "Muat Lebih Banyak"}
          </Button>
        </div>
      )}

      {/* Safe Plain-Text Preview Modal */}
      <Dialog
        open={Boolean(previewDocId)}
        onOpenChange={(open) => {
          if (!open) setPreviewDocId(null);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              {previewDoc && (
                <>
                  <Badge variant="brand">
                    {DOC_TYPE_LABELS[previewDoc.doc_type]} · Fase {previewDoc.grade_phase}
                  </Badge>
                  <Badge variant="default">{previewDoc.subject_name}</Badge>
                  <Badge variant="outline" className="tabular-nums">
                    {previewDoc.effective_weeks} Pekan · {previewDoc.total_jp} JP
                  </Badge>
                </>
              )}
            </div>
            <DialogTitle>{previewDoc?.title ?? "Memuat Pratinjau Dokumen..."}</DialogTitle>
            {previewDoc && (
              <DialogDescription>
                Disusun oleh <strong>{previewDoc.author_name}</strong> · Tahun Ajaran{" "}
                {previewDoc.academic_year_label} · Pedagogi: {previewDoc.pedagogy_model}
              </DialogDescription>
            )}
          </DialogHeader>

          {previewQuery.isLoading && (
            <div className="text-text-secondary py-8 text-center text-sm">
              Memuat isi dokumen kurikulum...
            </div>
          )}

          {previewQuery.isError && (
            <div
              role="alert"
              className="border-hairline bg-danger-bg text-danger-fg mt-4 rounded-md border px-4 py-3 text-sm"
            >
              {previewQuery.error instanceof ApiClientError
                ? previewQuery.error.message
                : "Gagal memuat pratinjau dokumen."}
            </div>
          )}

          {previewDoc && (
            <div className="mt-4 flex flex-col gap-4">
              {previewDoc.is_ai_draft && !previewDoc.reviewed_by_teacher && (
                <div
                  role="alert"
                  className="border-hairline bg-warning-bg text-warning-fg flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{MANDATORY_AI_DRAFT_BANNER_TEXT}</span>
                </div>
              )}

              {previewDoc.graduate_dimensions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-text-secondary text-xs font-medium">Profil Lulusan:</span>
                  {previewDoc.graduate_dimensions.map((code) => (
                    <Badge key={code} variant="outline">
                      {DIMENSION_LABEL_BY_CODE[code] ?? code}
                    </Badge>
                  ))}
                </div>
              )}

              <Tabs value={previewTab} onValueChange={setPreviewTab}>
                <TabsList className="overflow-x-auto">
                  <TabsTrigger value="rpm">RPM / Modul Ajar</TabsTrigger>
                  <TabsTrigger value="lkpd">LKPD</TabsTrigger>
                  <TabsTrigger value="rubrik">Rubrik</TabsTrigger>
                  <TabsTrigger value="instrumen">Instrumen</TabsTrigger>
                  <TabsTrigger value="refleksi">Refleksi</TabsTrigger>
                </TabsList>

                <TabsContent value="rpm" className="flex flex-col gap-3 pt-4">
                  {previewDoc.content_json.prota_promes && (
                    <div className="border-hairline rounded-md border p-3">
                      <h3 className="text-text-primary mb-2 text-xs font-semibold">
                        Matriks Prota/Promes ({previewDoc.content_json.prota_promes.semester})
                      </h3>
                      <div className="flex flex-col gap-1.5">
                        {previewDoc.content_json.prota_promes.entries.map((entry, idx) => (
                          <div
                            key={idx}
                            className="bg-subtle/60 flex items-center justify-between gap-3 rounded px-3 py-1.5 text-xs tabular-nums"
                          >
                            <span className="text-text-primary font-medium">
                              {entry.materi_pokok}
                            </span>
                            <span className="text-text-secondary shrink-0">
                              {entry.alokasi_minggu} pekan · {entry.alokasi_jp ?? 0} JP
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewDoc.content_json.atp && (
                    <div className="border-hairline rounded-md border p-3">
                      <h3 className="text-text-primary mb-2 text-xs font-semibold">
                        Alur Tujuan Pembelajaran (ATP)
                      </h3>
                      <div className="flex flex-col gap-2">
                        {previewDoc.content_json.atp.alur_tujuan.map((tp, idx) => (
                          <div key={idx} className="bg-subtle/60 rounded p-2.5 text-xs">
                            <div className="text-brand font-semibold tabular-nums">
                              {tp.kode_tp} · {tp.materi_pokok} ({tp.estimasi_jp} JP)
                            </div>
                            <p className="text-text-primary mt-1 whitespace-pre-wrap">
                              {stripHtmlToText(tp.tujuan_pembelajaran)}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">1. Identifikasi</h3>
                    <p className="text-text-secondary mt-1 text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(previewDoc.content_json.rpm_modul_ajar.identifikasi) ||
                        "Belum diisi."}
                    </p>
                  </div>
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">
                      2. Desain Pembelajaran
                    </h3>
                    <p className="text-text-secondary mt-1 text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(
                        previewDoc.content_json.rpm_modul_ajar.desain_pembelajaran
                      ) || "Belum diisi."}
                    </p>
                  </div>
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">
                      3. Pengalaman Belajar
                    </h3>
                    <div className="text-text-secondary mt-1 flex flex-col gap-2 text-sm leading-6">
                      <p className="whitespace-pre-wrap">
                        <strong className="text-text-primary">Memahami: </strong>
                        {stripHtmlToText(
                          previewDoc.content_json.rpm_modul_ajar.pengalaman_belajar.memahami
                        ) || "-"}
                      </p>
                      <p className="whitespace-pre-wrap">
                        <strong className="text-text-primary">Mengaplikasi: </strong>
                        {stripHtmlToText(
                          previewDoc.content_json.rpm_modul_ajar.pengalaman_belajar.mengaplikasi
                        ) || "-"}
                      </p>
                      <p className="whitespace-pre-wrap">
                        <strong className="text-text-primary">Merefleksi: </strong>
                        {stripHtmlToText(
                          previewDoc.content_json.rpm_modul_ajar.pengalaman_belajar.merefleksi
                        ) || "-"}
                      </p>
                    </div>
                  </div>
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">4. Asesmen</h3>
                    <p className="text-text-secondary mt-1 text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(previewDoc.content_json.rpm_modul_ajar.asesmen) ||
                        "Belum diisi."}
                    </p>
                  </div>
                </TabsContent>

                <TabsContent value="lkpd" className="flex flex-col gap-3 pt-4">
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-sm font-semibold">
                      {previewDoc.content_json.lkpd.judul || "LKPD Peserta Didik"}
                    </h3>
                    <p className="text-text-secondary mt-1 text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(previewDoc.content_json.lkpd.petunjuk_belajar) ||
                        "Tidak ada petunjuk belajar."}
                    </p>
                  </div>
                  {previewDoc.content_json.lkpd.aktivitas.map((act, idx) => (
                    <div key={idx} className="border-hairline bg-subtle/40 rounded-md border p-3">
                      <div className="text-brand text-xs font-semibold tabular-nums">
                        Aktivitas {act.nomor}: {act.judul}
                      </div>
                      <p className="text-text-primary mt-1 text-sm whitespace-pre-wrap">
                        {stripHtmlToText(act.instruksi)}
                      </p>
                      {act.hasil_yang_diharapkan && (
                        <p className="text-text-secondary mt-1 text-xs whitespace-pre-wrap">
                          Target hasil: {stripHtmlToText(act.hasil_yang_diharapkan)}
                        </p>
                      )}
                    </div>
                  ))}
                </TabsContent>

                <TabsContent value="rubrik" className="flex flex-col gap-3 pt-4">
                  <p className="text-text-secondary text-xs">
                    Skala: <strong>{previewDoc.content_json.rubrik.skala_penilaian}</strong>
                  </p>
                  {previewDoc.content_json.rubrik.kriteria.map((crit, idx) => (
                    <div key={idx} className="border-hairline rounded-md border p-3 text-xs">
                      <div className="text-text-primary flex items-center justify-between font-semibold">
                        <span>{crit.aspek}</span>
                        <span className="tabular-nums">{crit.bobot_persen}%</span>
                      </div>
                      <div className="text-text-secondary mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                          <strong className="text-text-primary">Mahir:</strong>{" "}
                          {stripHtmlToText(crit.indikator_mahir) || "-"}
                        </div>
                        <div>
                          <strong className="text-text-primary">Cakap:</strong>{" "}
                          {stripHtmlToText(crit.indikator_cakap) || "-"}
                        </div>
                        <div>
                          <strong className="text-text-primary">Berkembang:</strong>{" "}
                          {stripHtmlToText(crit.indikator_berkembang) || "-"}
                        </div>
                      </div>
                    </div>
                  ))}
                </TabsContent>

                <TabsContent value="instrumen" className="flex flex-col gap-3 pt-4">
                  {previewDoc.content_json.instrumen.ringkasan && (
                    <p className="text-text-secondary text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(previewDoc.content_json.instrumen.ringkasan)}
                    </p>
                  )}
                  {previewDoc.content_json.instrumen.daftar_pertanyaan.map((item, idx) => (
                    <div key={idx} className="border-hairline bg-subtle/40 rounded-md border p-3">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Badge variant="outline" className="tabular-nums">
                          #{item.nomor} · {item.jenis}
                        </Badge>
                      </div>
                      <p className="text-text-primary mt-1.5 text-sm whitespace-pre-wrap">
                        {stripHtmlToText(item.pertanyaan)}
                      </p>
                      {item.kunci_atau_panduan && (
                        <p className="text-text-secondary mt-1 text-xs whitespace-pre-wrap">
                          Panduan: {stripHtmlToText(item.kunci_atau_panduan)}
                        </p>
                      )}
                    </div>
                  ))}
                </TabsContent>

                <TabsContent value="refleksi" className="flex flex-col gap-3 pt-4">
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">Refleksi Guru</h3>
                    <ul className="text-text-secondary mt-1 list-disc space-y-1 pl-4 text-sm">
                      {previewDoc.content_json.refleksi.refleksi_guru.map((line, idx) => (
                        <li key={idx}>{stripHtmlToText(line)}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">
                      Refleksi Peserta Didik
                    </h3>
                    <ul className="text-text-secondary mt-1 list-disc space-y-1 pl-4 text-sm">
                      {previewDoc.content_json.refleksi.refleksi_peserta_didik.map((line, idx) => (
                        <li key={idx}>{stripHtmlToText(line)}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border-hairline rounded-md border p-3">
                    <h3 className="text-text-primary text-xs font-semibold">
                      Rencana Tindak Lanjut
                    </h3>
                    <p className="text-text-secondary mt-1 text-sm leading-6 whitespace-pre-wrap">
                      {stripHtmlToText(previewDoc.content_json.refleksi.rencana_tindak_lanjut) ||
                        "-"}
                    </p>
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          )}

          <DialogFooter className="border-hairline border-t pt-4">
            {previewDoc && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExportPreview("docx")}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>{exportingFormat === "docx" ? "Mengunduh..." : "Unduh Word"}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExportPreview("pdf")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>{exportingFormat === "pdf" ? "Mengunduh..." : "Unduh PDF Berkop"}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!isTeacher || cloningDocId === previewDoc.id}
                  onClick={() => {
                    cloneMutation.mutate(previewDoc.id, {
                      onSuccess: () => setPreviewDocId(null),
                    });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {cloningDocId === previewDoc.id ? "Menyalin..." : "Salin ke Dokumen Saya"}
                  </span>
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
