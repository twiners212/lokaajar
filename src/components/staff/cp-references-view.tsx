"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Check, Copy, Filter, Search, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  CURRICULUM_PHASES,
  EDUCATION_LEVELS,
  OFFICIAL_GRADUATE_DIMENSIONS,
  type CurriculumGraduateDimensionsJson,
  type CurriculumPhase,
  type EducationLevel,
  type GraduateDimensionCode,
} from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "./providers";

export interface CpReferenceItem {
  id: string;
  regulation_code: string;
  education_level: EducationLevel;
  phase: CurriculumPhase;
  subject_name: string;
  element_name: string;
  cp_text: string;
  graduate_dimensions: CurriculumGraduateDimensionsJson;
  version: string;
}

interface CpReferencesResponse {
  items: CpReferenceItem[];
}

const DIMENSION_LABEL_BY_CODE: Record<GraduateDimensionCode, string> =
  OFFICIAL_GRADUATE_DIMENSIONS.reduce(
    (acc, item) => {
      acc[item.code] = item.label;
      return acc;
    },
    {} as Record<GraduateDimensionCode, string>
  );

const PHASE_DESCRIPTION: Record<CurriculumPhase, string> = {
  A: "Fase A (SD Kelas 1–2)",
  B: "Fase B (SD Kelas 3–4)",
  C: "Fase C (SD Kelas 5–6)",
  D: "Fase D (SMP Kelas 7–9)",
  E: "Fase E (SMA/SMK Kelas 10)",
  F: "Fase F (SMA/SMK Kelas 11–12)",
};

/**
 * Filterable Permendikdasmen No. 13/2025 Capaian Pembelajaran (CP) & 8 Dimensi Profil Lulusan viewer.
 */
export function CpReferencesView() {
  const [levelFilter, setLevelFilter] = React.useState<string>("");
  const [phaseFilter, setPhaseFilter] = React.useState<string>("");
  const [subjectQuery, setSubjectQuery] = React.useState<string>("");
  const [debouncedSubject, setDebouncedSubject] = React.useState<string>("");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [showDimensionsGuide, setShowDimensionsGuide] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSubject(subjectQuery.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [subjectQuery]);

  const queryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (levelFilter) params.set("level", levelFilter);
    if (phaseFilter) params.set("phase", phaseFilter);
    if (debouncedSubject) params.set("subject", debouncedSubject);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [levelFilter, phaseFilter, debouncedSubject]);

  const cpQuery = useQuery({
    queryKey: ["cp-references", levelFilter, phaseFilter, debouncedSubject],
    queryFn: () =>
      fetchApiJson<CpReferencesResponse>(`/api/v1/curriculum/cp-references${queryString}`),
  });

  const items = cpQuery.data?.items ?? [];

  const handleCopyCp = async (item: CpReferenceItem) => {
    const text = `[${item.education_level} · Fase ${item.phase} · ${item.subject_name} — ${item.element_name}]\n${item.cp_text}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
    } catch {
      // Clipboard API unavailable in restricted browser contexts
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="brand">Permendikdasmen No. 13 Tahun 2025</Badge>
            <Badge variant="success" className="tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />0 Kuota AI
            </Badge>
          </div>
          <h1 className="text-text-primary mt-1 text-2xl font-semibold tracking-tight">
            Referensi Capaian Pembelajaran (CP) &amp; Profil Lulusan
          </h1>
          <p className="text-text-secondary text-sm leading-6">
            Basis data resmi Capaian Pembelajaran per jenjang, fase (A–F), mata pelajaran, dan 8
            Dimensi Profil Lulusan siap salin untuk penyusunan Prota, Promes, ATP, dan RPM.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={() => setShowDimensionsGuide((prev) => !prev)}
          className="shrink-0"
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>
            {showDimensionsGuide
              ? "Tutup 8 Dimensi Profil Lulusan"
              : "Lihat 8 Dimensi Profil Lulusan"}
          </span>
        </Button>
      </section>

      {/* Collapsible 8 Dimensi Profil Lulusan Reference */}
      {showDimensionsGuide && (
        <Card>
          <CardHeader className="border-hairline border-b px-5 py-4">
            <CardTitle className="text-base font-semibold">
              8 Dimensi Profil Lulusan (Permendikdasmen No. 13 Tahun 2025)
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
            {OFFICIAL_GRADUATE_DIMENSIONS.map((dim, idx) => (
              <div
                key={dim.code}
                className="border-hairline bg-subtle/60 flex flex-col gap-1 rounded-md border p-3"
              >
                <span className="text-brand text-xs font-semibold tabular-nums">
                  {idx + 1}. {dim.label}
                </span>
                <p className="text-text-secondary text-xs leading-5">{dim.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="flex flex-col gap-1.5 sm:col-span-3">
              <Label htmlFor="cp-filter-level">Jenjang Pendidikan</Label>
              <Select
                id="cp-filter-level"
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
              >
                <option value="">Semua Jenjang (SD–SMK)</option>
                {EDUCATION_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-3">
              <Label htmlFor="cp-filter-phase">Fase Kurikulum</Label>
              <Select
                id="cp-filter-phase"
                value={phaseFilter}
                onChange={(e) => setPhaseFilter(e.target.value)}
              >
                <option value="">Semua Fase (A–F)</option>
                {CURRICULUM_PHASES.map((phase) => (
                  <option key={phase} value={phase}>
                    {PHASE_DESCRIPTION[phase]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-4">
              <Label htmlFor="cp-filter-subject">Cari Mata Pelajaran</Label>
              <div className="relative">
                <Search
                  className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  aria-hidden="true"
                />
                <Input
                  id="cp-filter-subject"
                  value={subjectQuery}
                  onChange={(e) => setSubjectQuery(e.target.value)}
                  placeholder="Mis. Matematika, IPA, Bahasa Indonesia..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="flex items-end sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setLevelFilter("");
                  setPhaseFilter("");
                  setSubjectQuery("");
                }}
              >
                <Filter className="h-4 w-4" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Header */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-text-secondary text-xs font-medium tabular-nums">
          {cpQuery.isLoading
            ? "Memuat referensi Capaian Pembelajaran..."
            : `Menampilkan ${items.length} elemen Capaian Pembelajaran`}
        </p>
      </div>

      {/* Error State */}
      {cpQuery.isError && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {cpQuery.error instanceof ApiClientError
            ? cpQuery.error.message
            : "Gagal memuat referensi Capaian Pembelajaran."}
        </div>
      )}

      {/* Empty State */}
      {!cpQuery.isLoading && !cpQuery.isError && items.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <BookOpen className="text-text-secondary h-8 w-8" aria-hidden="true" />
            <p className="text-text-primary text-sm font-semibold">
              Tidak ada referensi CP yang cocok dengan filter Anda
            </p>
            <p className="text-text-secondary max-w-md text-xs leading-5">
              Coba hapus filter jenjang/fase atau gunakan kata kunci mata pelajaran yang lebih umum.
            </p>
          </CardContent>
        </Card>
      )}

      {/* CP Cards List */}
      <div className="flex flex-col gap-4">
        {items.map((item) => {
          const isCopied = copiedId === item.id;
          const recommendedCodes = item.graduate_dimensions?.recommended_codes ?? [];
          return (
            <Card key={item.id}>
              <CardHeader className="border-hairline flex flex-col justify-between gap-3 border-b px-5 py-4 sm:flex-row sm:items-center">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand">{item.education_level}</Badge>
                    <Badge variant="info">Fase {item.phase}</Badge>
                    <span className="text-text-primary text-sm font-semibold">
                      {item.subject_name}
                    </span>
                  </div>
                  <CardTitle className="text-base font-semibold">
                    Elemen: {item.element_name}
                  </CardTitle>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopyCp(item)}
                  className="shrink-0"
                >
                  {isCopied ? (
                    <>
                      <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salin CP</span>
                    </>
                  )}
                </Button>
              </CardHeader>

              <CardContent className="flex flex-col gap-4 p-5">
                <p className="text-text-primary text-[15px] leading-6">{item.cp_text}</p>

                {recommendedCodes.length > 0 && (
                  <div className="border-hairline flex flex-wrap items-center gap-2 border-t pt-3">
                    <span className="text-text-secondary text-xs font-medium">
                      Dimensi Profil Lulusan Disarankan:
                    </span>
                    {recommendedCodes.map((code) => (
                      <Badge key={code} variant="outline">
                        {DIMENSION_LABEL_BY_CODE[code] ?? code}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
