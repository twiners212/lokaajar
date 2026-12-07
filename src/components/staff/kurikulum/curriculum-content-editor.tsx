"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, GitBranch, Plus, Sparkles, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  CURRICULUM_INSTRUMENT_KINDS,
  OFFICIAL_GRADUATE_DIMENSIONS,
  type CurriculumContentJson,
  type CurriculumDocType,
  type CurriculumInstrumentKind,
  type GraduateDimensionCode,
} from "@/db/schema/types";
import {
  DOC_TYPE_SHORT_LABELS,
  MANDATORY_AI_DRAFT_BANNER_TEXT,
  stripHtmlToText,
  type CurriculumLinkedDocRef,
} from "./types";

export interface CurriculumContentEditorProps {
  docType: CurriculumDocType;
  content: CurriculumContentJson;
  onChange: (next: CurriculumContentJson) => void;
  readOnly: boolean;
  isGeneratingAi: boolean;
  jpPerWeek: number;
  effectiveWeeks: number;
  totalJp: number;
  schoolName: string;
  academicYearLabel: string;
  isAiDraft: boolean;
  reviewedByTeacher: boolean;
  hasExistingDoc: boolean;
  isMarkingReviewed: boolean;
  onMarkReviewed: () => void;
  parentDoc?: CurriculumLinkedDocRef | null;
  childDocs?: CurriculumLinkedDocRef[];
  onSelectLinkedDoc?: (docId: string) => void;
}

const INSTRUMENT_KIND_LABELS: Record<CurriculumInstrumentKind, string> = {
  FORMATIF: "Formatif",
  SUMATIF: "Sumatif",
  OBSERVASI: "Observasi",
};

/**
 * Normalizes `CurriculumContentJson` HTML strings into clean plain text for textarea editing.
 */
export function normalizeContentJsonForEditing(raw: CurriculumContentJson): CurriculumContentJson {
  return {
    ...(raw.topic ? { topic: stripHtmlToText(raw.topic) } : {}),
    ...(raw.grade_level ? { grade_level: stripHtmlToText(raw.grade_level) } : {}),
    ...(raw.cp_summary ? { cp_summary: stripHtmlToText(raw.cp_summary) } : {}),
    ...(raw.learning_objectives
      ? { learning_objectives: raw.learning_objectives.map((item) => stripHtmlToText(item)) }
      : {}),
    rpm_modul_ajar: {
      identifikasi: stripHtmlToText(raw.rpm_modul_ajar.identifikasi),
      desain_pembelajaran: stripHtmlToText(raw.rpm_modul_ajar.desain_pembelajaran),
      pengalaman_belajar: {
        memahami: stripHtmlToText(raw.rpm_modul_ajar.pengalaman_belajar.memahami),
        mengaplikasi: stripHtmlToText(raw.rpm_modul_ajar.pengalaman_belajar.mengaplikasi),
        merefleksi: stripHtmlToText(raw.rpm_modul_ajar.pengalaman_belajar.merefleksi),
      },
      asesmen: stripHtmlToText(raw.rpm_modul_ajar.asesmen),
    },
    lkpd: {
      judul: stripHtmlToText(raw.lkpd.judul),
      petunjuk_belajar: stripHtmlToText(raw.lkpd.petunjuk_belajar),
      aktivitas: raw.lkpd.aktivitas.map((act, idx) => ({
        nomor: act.nomor ?? idx + 1,
        judul: stripHtmlToText(act.judul),
        instruksi: stripHtmlToText(act.instruksi),
        hasil_yang_diharapkan: stripHtmlToText(act.hasil_yang_diharapkan),
      })),
    },
    rubrik: {
      skala_penilaian: stripHtmlToText(raw.rubrik.skala_penilaian),
      kriteria: raw.rubrik.kriteria.map((crit) => ({
        aspek: stripHtmlToText(crit.aspek),
        indikator_mahir: stripHtmlToText(crit.indikator_mahir),
        indikator_cakap: stripHtmlToText(crit.indikator_cakap),
        indikator_berkembang: stripHtmlToText(crit.indikator_berkembang),
        bobot_persen: Number(crit.bobot_persen) || 0,
      })),
    },
    instrumen: {
      ringkasan: stripHtmlToText(raw.instrumen.ringkasan),
      daftar_pertanyaan: raw.instrumen.daftar_pertanyaan.map((item, idx) => ({
        nomor: item.nomor ?? idx + 1,
        jenis: item.jenis,
        pertanyaan: stripHtmlToText(item.pertanyaan),
        kunci_atau_panduan: stripHtmlToText(item.kunci_atau_panduan),
      })),
    },
    refleksi: {
      refleksi_guru: raw.refleksi.refleksi_guru.map((line) => stripHtmlToText(line)),
      refleksi_peserta_didik: raw.refleksi.refleksi_peserta_didik.map((line) =>
        stripHtmlToText(line)
      ),
      rencana_tindak_lanjut: stripHtmlToText(raw.refleksi.rencana_tindak_lanjut),
    },
    ...(raw.prota_promes
      ? {
          prota_promes: {
            semester: raw.prota_promes.semester,
            entries: raw.prota_promes.entries.map((entry) => ({
              materi_pokok: stripHtmlToText(entry.materi_pokok),
              alokasi_minggu: entry.alokasi_minggu,
              alokasi_jp: entry.alokasi_jp,
              ...(entry.bulan_atau_pekan
                ? { bulan_atau_pekan: stripHtmlToText(entry.bulan_atau_pekan) }
                : {}),
              ...(entry.keterangan ? { keterangan: stripHtmlToText(entry.keterangan) } : {}),
            })),
          },
        }
      : {}),
    ...(raw.atp
      ? {
          atp: {
            alur_tujuan: raw.atp.alur_tujuan.map((item) => ({
              kode_tp: stripHtmlToText(item.kode_tp),
              tujuan_pembelajaran: stripHtmlToText(item.tujuan_pembelajaran),
              materi_pokok: stripHtmlToText(item.materi_pokok),
              estimasi_jp: item.estimasi_jp,
              profil_lulusan_terkait: [...item.profil_lulusan_terkait],
            })),
          },
        }
      : {}),
  };
}

function GeneratingSkeletonPanel() {
  return (
    <div className="flex flex-col gap-5 p-5 sm:p-6" aria-live="polite" aria-busy="true">
      <div className="border-hairline bg-brand-tint/60 flex items-center gap-3 rounded-md border px-4 py-3">
        <Sparkles
          className="text-brand-on-tint h-4 w-4 shrink-0 animate-pulse"
          aria-hidden="true"
        />
        <div className="flex flex-col gap-0.5">
          <span className="text-brand-on-tint text-sm font-semibold">
            Menyusun draf perangkat ajar Permendikdasmen 13/2025...
          </span>
          <span className="text-text-secondary text-xs">
            Melengkapi tab RPM/Modul Ajar, LKPD, Rubrik, Instrumen, dan Refleksi secara terstruktur.
          </span>
        </div>
      </div>

      {[
        "1. Identifikasi & Konteks Kelas",
        "2. Desain Pembelajaran & 8 Dimensi Profil Lulusan",
        "3. Pengalaman Belajar (Memahami, Mengaplikasi, Merefleksi)",
        "4. Asesmen & LKPD Terstruktur",
      ].map((heading) => (
        <div
          key={heading}
          className="border-hairline bg-elevated flex flex-col gap-2.5 rounded-md border p-4"
        >
          <div className="text-text-secondary text-xs font-semibold">{heading}</div>
          <div className="bg-subtle h-4 w-3/4 animate-pulse rounded" />
          <div className="bg-subtle h-4 w-full animate-pulse rounded" />
          <div className="bg-subtle h-4 w-5/6 animate-pulse rounded" />
        </div>
      ))}
    </div>
  );
}

/**
 * Right-panel structured editor for SCR-04 (`RPM/Modul Ajar | LKPD | Rubrik | Instrumen | Refleksi`)
 * with permanent teacher-review amber banner and zero raw HTML injection.
 */
export function CurriculumContentEditor({
  docType,
  content,
  onChange,
  readOnly,
  isGeneratingAi,
  jpPerWeek,
  effectiveWeeks,
  totalJp,
  schoolName,
  academicYearLabel,
  isAiDraft,
  reviewedByTeacher,
  hasExistingDoc,
  isMarkingReviewed,
  onMarkReviewed,
  parentDoc,
  childDocs = [],
  onSelectLinkedDoc,
}: CurriculumContentEditorProps) {
  const [activeTab, setActiveTab] = React.useState<string>("rpm");

  const rubrikTotalWeight = React.useMemo(
    () => content.rubrik.kriteria.reduce((sum, item) => sum + (Number(item.bobot_persen) || 0), 0),
    [content.rubrik.kriteria]
  );

  const safeJpPerWeek = Number.isFinite(jpPerWeek) && jpPerWeek >= 1 ? jpPerWeek : 1;

  const updateRpm = (patch: Partial<CurriculumContentJson["rpm_modul_ajar"]>) => {
    onChange({
      ...content,
      rpm_modul_ajar: {
        ...content.rpm_modul_ajar,
        ...patch,
      },
    });
  };

  const updatePengalaman = (
    field: keyof CurriculumContentJson["rpm_modul_ajar"]["pengalaman_belajar"],
    value: string
  ) => {
    updateRpm({
      pengalaman_belajar: {
        ...content.rpm_modul_ajar.pengalaman_belajar,
        [field]: value,
      },
    });
  };

  return (
    <section
      aria-label="Editor Dokumen Kurikulum Terstruktur"
      className="border-hairline bg-elevated flex flex-col overflow-hidden rounded-lg border"
    >
      {/* Mandatory Permanent Amber Warning Banner (DESIGN.md §5.3) */}
      <div
        role="alert"
        className="border-hairline bg-warning-bg text-warning-fg flex flex-col justify-between gap-3 border-b px-5 py-3 sm:flex-row sm:items-center"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="text-[13px] leading-5 font-semibold">{MANDATORY_AI_DRAFT_BANNER_TEXT}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasExistingDoc ? (
            reviewedByTeacher ? (
              <Badge variant="success" className="shrink-0">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sudah Ditinjau</span>
              </Badge>
            ) : (
              !readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isMarkingReviewed}
                  onClick={onMarkReviewed}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isMarkingReviewed ? "Menyimpan..." : "Tandai Sudah Ditinjau"}</span>
                </Button>
              )
            )
          ) : (
            <Badge variant={isAiDraft ? "warning" : "outline"} className="shrink-0">
              {isAiDraft ? "Draf AI Baru" : "Draf Manual Baru"}
            </Badge>
          )}
        </div>
      </div>

      {isGeneratingAi ? (
        <GeneratingSkeletonPanel />
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col">
          <TabsList className="bg-elevated overflow-x-auto px-2 sm:px-5">
            <TabsTrigger value="rpm">RPM / Modul Ajar</TabsTrigger>
            <TabsTrigger value="lkpd">
              LKPD
              {content.lkpd.aktivitas.length > 0 && (
                <span className="text-text-secondary ml-1.5 text-xs tabular-nums">
                  ({content.lkpd.aktivitas.length})
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="rubrik">
              Rubrik
              {content.rubrik.kriteria.length > 0 && (
                <span className="text-text-secondary ml-1.5 text-xs tabular-nums">
                  ({content.rubrik.kriteria.length})
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="instrumen">
              Instrumen
              {content.instrumen.daftar_pertanyaan.length > 0 && (
                <span className="text-text-secondary ml-1.5 text-xs tabular-nums">
                  ({content.instrumen.daftar_pertanyaan.length})
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="refleksi">Refleksi</TabsTrigger>
          </TabsList>

          {/* School Identity & Curriculum Lineage Strip */}
          <div className="px-5 pt-5">
            <div className="border-hairline bg-subtle grid grid-cols-1 gap-3 rounded-md border p-4 text-[13px] tabular-nums sm:grid-cols-2">
              <div>
                <span className="text-text-secondary font-medium">Instansi: </span>
                <span className="text-text-primary font-semibold">{schoolName}</span>
              </div>
              <div>
                <span className="text-text-secondary font-medium">Tahun Ajaran: </span>
                <span className="text-text-primary font-semibold">{academicYearLabel}</span>
              </div>
              <div>
                <span className="text-text-secondary font-medium">Kurikulum: </span>
                <span className="text-text-primary font-semibold">Permendikdasmen No. 13/2025</span>
              </div>
              <div>
                <span className="text-text-secondary font-medium">Alokasi Waktu: </span>
                <span className="text-text-primary font-semibold">
                  {effectiveWeeks} Pekan × {jpPerWeek} JP = {totalJp} JP
                </span>
              </div>

              {(parentDoc || childDocs.length > 0) && (
                <div className="border-hairline flex flex-wrap items-center gap-2 border-t pt-2.5 sm:col-span-2">
                  <GitBranch className="text-text-secondary h-3.5 w-3.5" aria-hidden="true" />
                  {parentDoc && (
                    <button
                      type="button"
                      onClick={() => onSelectLinkedDoc?.(parentDoc.id)}
                      className="border-hairline bg-elevated text-brand hover:border-brand inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors"
                    >
                      <span>Induk ({DOC_TYPE_SHORT_LABELS[parentDoc.doc_type]}):</span>
                      <span className="max-w-[180px] truncate font-semibold">
                        {parentDoc.title}
                      </span>
                    </button>
                  )}
                  {childDocs.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => onSelectLinkedDoc?.(child.id)}
                      className="border-hairline bg-elevated text-text-primary hover:border-brand inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors"
                    >
                      <span>Turunan ({DOC_TYPE_SHORT_LABELS[child.doc_type]}):</span>
                      <span className="max-w-[180px] truncate font-semibold">{child.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* TAB 1: RPM / MODUL AJAR (+ Prota/Promes or ATP matrix when applicable) */}
          <TabsContent value="rpm" className="flex flex-col gap-5 p-5">
            {(docType === "PROTA" || docType === "PROMES") && (
              <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-text-primary text-[15px] font-semibold">
                      Matriks{" "}
                      {docType === "PROTA"
                        ? "Program Tahunan (Prota)"
                        : "Program Semester (Promes)"}
                    </h3>
                    <p className="text-text-secondary text-xs">
                      Alokasi JP tiap baris dihitung deterministik dari Minggu × {safeJpPerWeek}{" "}
                      JP/pekan.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label="Semester Prota atau Promes"
                      disabled={readOnly}
                      value={
                        content.prota_promes?.semester ?? (docType === "PROTA" ? "TAHUNAN" : "1")
                      }
                      onChange={(e) => {
                        const semester = e.target.value as "1" | "2" | "TAHUNAN";
                        onChange({
                          ...content,
                          prota_promes: {
                            semester,
                            entries: content.prota_promes?.entries ?? [],
                          },
                        });
                      }}
                      className="h-9 w-36 text-xs"
                    >
                      <option value="TAHUNAN">Tahunan</option>
                      <option value="1">Semester 1</option>
                      <option value="2">Semester 2</option>
                    </Select>
                    {!readOnly && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const existing = content.prota_promes?.entries ?? [];
                          onChange({
                            ...content,
                            prota_promes: {
                              semester:
                                content.prota_promes?.semester ??
                                (docType === "PROTA" ? "TAHUNAN" : "1"),
                              entries: [
                                ...existing,
                                {
                                  materi_pokok: `Materi Pokok ${existing.length + 1}`,
                                  alokasi_minggu: 2,
                                  alokasi_jp: 2 * safeJpPerWeek,
                                  bulan_atau_pekan: "",
                                  keterangan: "",
                                },
                              ],
                            },
                          });
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tambah Baris</span>
                      </Button>
                    )}
                  </div>
                </div>

                {(content.prota_promes?.entries ?? []).length === 0 ? (
                  <p className="text-text-secondary text-xs">
                    Belum ada baris alokasi materi. Klik &ldquo;Tambah Baris&rdquo; untuk menyusun
                    tabel.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {(content.prota_promes?.entries ?? []).map((entry, idx) => (
                      <div
                        key={idx}
                        className="border-hairline bg-subtle/40 grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-12 sm:items-end"
                      >
                        <div className="flex flex-col gap-1 sm:col-span-5">
                          <Label className="text-xs">Materi Pokok</Label>
                          <Input
                            disabled={readOnly}
                            value={entry.materi_pokok}
                            onChange={(e) => {
                              const next = [...(content.prota_promes?.entries ?? [])];
                              next[idx] = { ...entry, materi_pokok: e.target.value };
                              onChange({
                                ...content,
                                prota_promes: {
                                  semester: content.prota_promes?.semester ?? "TAHUNAN",
                                  entries: next,
                                },
                              });
                            }}
                          />
                        </div>
                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <Label className="text-xs">Minggu</Label>
                          <Input
                            type="number"
                            min={1}
                            max={52}
                            disabled={readOnly}
                            className="tabular-nums"
                            value={entry.alokasi_minggu}
                            onChange={(e) => {
                              const weeksVal = Math.max(
                                1,
                                Math.min(52, Number(e.target.value) || 1)
                              );
                              const next = [...(content.prota_promes?.entries ?? [])];
                              next[idx] = {
                                ...entry,
                                alokasi_minggu: weeksVal,
                                alokasi_jp: weeksVal * safeJpPerWeek,
                              };
                              onChange({
                                ...content,
                                prota_promes: {
                                  semester: content.prota_promes?.semester ?? "TAHUNAN",
                                  entries: next,
                                },
                              });
                            }}
                          />
                        </div>
                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <Label className="text-xs">Alokasi JP</Label>
                          <div className="border-hairline bg-brand-tint text-brand-on-tint flex h-10 items-center justify-center rounded-md border px-2 text-xs font-semibold tabular-nums">
                            {entry.alokasi_minggu * safeJpPerWeek} JP
                          </div>
                        </div>
                        <div className="flex flex-col gap-1 sm:col-span-2">
                          <Label className="text-xs">Pekan / Bulan</Label>
                          <Input
                            disabled={readOnly}
                            value={entry.bulan_atau_pekan ?? ""}
                            placeholder="Juli - Ags"
                            onChange={(e) => {
                              const next = [...(content.prota_promes?.entries ?? [])];
                              next[idx] = { ...entry, bulan_atau_pekan: e.target.value };
                              onChange({
                                ...content,
                                prota_promes: {
                                  semester: content.prota_promes?.semester ?? "TAHUNAN",
                                  entries: next,
                                },
                              });
                            }}
                          />
                        </div>
                        <div className="flex justify-end sm:col-span-1">
                          {!readOnly && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Hapus baris ${idx + 1}`}
                              onClick={() => {
                                const next = (content.prota_promes?.entries ?? []).filter(
                                  (_, i) => i !== idx
                                );
                                onChange({
                                  ...content,
                                  prota_promes: {
                                    semester: content.prota_promes?.semester ?? "TAHUNAN",
                                    entries: next,
                                  },
                                });
                              }}
                            >
                              <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {docType === "ATP" && (
              <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-text-primary text-[15px] font-semibold">
                      Alur Tujuan Pembelajaran (ATP)
                    </h3>
                    <p className="text-text-secondary text-xs">
                      Susun urutan kode TP, tujuan pembelajaran, materi pokok, dan estimasi JP.
                    </p>
                  </div>
                  {!readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const existing = content.atp?.alur_tujuan ?? [];
                        onChange({
                          ...content,
                          atp: {
                            alur_tujuan: [
                              ...existing,
                              {
                                kode_tp: `TP-${existing.length + 1}`,
                                tujuan_pembelajaran: "",
                                materi_pokok: "",
                                estimasi_jp: 4,
                                profil_lulusan_terkait: ["PENALARAN_KRITIS"],
                              },
                            ],
                          },
                        });
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tambah TP</span>
                    </Button>
                  )}
                </div>

                {(content.atp?.alur_tujuan ?? []).map((tp, idx) => (
                  <div
                    key={idx}
                    className="border-hairline bg-subtle/40 flex flex-col gap-2.5 rounded-md border p-3"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <div className="flex flex-col gap-1 sm:col-span-3">
                        <Label className="text-xs">Kode TP</Label>
                        <Input
                          disabled={readOnly}
                          value={tp.kode_tp}
                          onChange={(e) => {
                            const next = [...(content.atp?.alur_tujuan ?? [])];
                            next[idx] = { ...tp, kode_tp: e.target.value };
                            onChange({ ...content, atp: { alur_tujuan: next } });
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-6">
                        <Label className="text-xs">Materi Pokok</Label>
                        <Input
                          disabled={readOnly}
                          value={tp.materi_pokok}
                          onChange={(e) => {
                            const next = [...(content.atp?.alur_tujuan ?? [])];
                            next[idx] = { ...tp, materi_pokok: e.target.value };
                            onChange({ ...content, atp: { alur_tujuan: next } });
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-2">
                        <Label className="text-xs">Estimasi JP</Label>
                        <Input
                          type="number"
                          min={1}
                          max={1000}
                          disabled={readOnly}
                          className="tabular-nums"
                          value={tp.estimasi_jp}
                          onChange={(e) => {
                            const next = [...(content.atp?.alur_tujuan ?? [])];
                            next[idx] = {
                              ...tp,
                              estimasi_jp: Math.max(1, Number(e.target.value) || 1),
                            };
                            onChange({ ...content, atp: { alur_tujuan: next } });
                          }}
                        />
                      </div>
                      <div className="flex items-end justify-end sm:col-span-1">
                        {!readOnly && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Hapus ${tp.kode_tp}`}
                            onClick={() => {
                              const next = (content.atp?.alur_tujuan ?? []).filter(
                                (_, i) => i !== idx
                              );
                              onChange({ ...content, atp: { alur_tujuan: next } });
                            }}
                          >
                            <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Tujuan Pembelajaran</Label>
                      <Textarea
                        disabled={readOnly}
                        className="min-h-[70px]"
                        value={tp.tujuan_pembelajaran}
                        onChange={(e) => {
                          const next = [...(content.atp?.alur_tujuan ?? [])];
                          next[idx] = { ...tp, tujuan_pembelajaran: e.target.value };
                          onChange({ ...content, atp: { alur_tujuan: next } });
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-text-secondary text-xs">Profil Lulusan:</span>
                      {OFFICIAL_GRADUATE_DIMENSIONS.map((dim) => {
                        const active = tp.profil_lulusan_terkait.includes(dim.code);
                        return (
                          <button
                            key={dim.code}
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              const current = tp.profil_lulusan_terkait;
                              const nextDims: GraduateDimensionCode[] = active
                                ? current.filter((c) => c !== dim.code)
                                : [...current, dim.code];
                              const next = [...(content.atp?.alur_tujuan ?? [])];
                              next[idx] = { ...tp, profil_lulusan_terkait: nextDims };
                              onChange({ ...content, atp: { alur_tujuan: next } });
                            }}
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              active
                                ? "border-brand bg-brand text-primary-foreground"
                                : "border-hairline bg-elevated text-text-secondary hover:text-text-primary"
                            }`}
                          >
                            {dim.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-hairline flex flex-col gap-2 rounded-md border p-4">
              <Label htmlFor="rpm-identifikasi" className="text-[15px] font-semibold">
                1. Identifikasi
              </Label>
              <Textarea
                id="rpm-identifikasi"
                disabled={readOnly}
                placeholder="Karakteristik peserta didik, materi pokok, dan dimensi profil lulusan yang disasar..."
                value={content.rpm_modul_ajar.identifikasi}
                onChange={(e) => updateRpm({ identifikasi: e.target.value })}
              />
            </div>

            <div className="border-hairline flex flex-col gap-2 rounded-md border p-4">
              <Label htmlFor="rpm-desain" className="text-[15px] font-semibold">
                2. Desain Pembelajaran
              </Label>
              <Textarea
                id="rpm-desain"
                disabled={readOnly}
                placeholder="Tujuan pembelajaran, praktik pedagogis, kemitraan, lingkungan belajar, dan pemanfaatan konteks kelas..."
                value={content.rpm_modul_ajar.desain_pembelajaran}
                onChange={(e) => updateRpm({ desain_pembelajaran: e.target.value })}
              />
            </div>

            <div className="border-hairline flex flex-col gap-3 rounded-md border p-4">
              <h3 className="text-text-primary text-[15px] font-semibold">
                3. Pengalaman Belajar (Memahami, Mengaplikasi, Merefleksi)
              </h3>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rpm-memahami" className="text-xs font-semibold">
                  Tahap Memahami
                </Label>
                <Textarea
                  id="rpm-memahami"
                  disabled={readOnly}
                  placeholder="Aktivitas eksplorasi konsep awal dan apersepsi bermakna..."
                  value={content.rpm_modul_ajar.pengalaman_belajar.memahami}
                  onChange={(e) => updatePengalaman("memahami", e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rpm-mengaplikasi" className="text-xs font-semibold">
                  Tahap Mengaplikasi
                </Label>
                <Textarea
                  id="rpm-mengaplikasi"
                  disabled={readOnly}
                  placeholder="Penerapan konsep pada studi kasus, diskusi kelompok, atau eksperimen kontekstual..."
                  value={content.rpm_modul_ajar.pengalaman_belajar.mengaplikasi}
                  onChange={(e) => updatePengalaman("mengaplikasi", e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rpm-merefleksi" className="text-xs font-semibold">
                  Tahap Merefleksi
                </Label>
                <Textarea
                  id="rpm-merefleksi"
                  disabled={readOnly}
                  placeholder="Kesimpulan bersama, umpan balik diri, dan keterkaitan dengan kehidupan nyata..."
                  value={content.rpm_modul_ajar.pengalaman_belajar.merefleksi}
                  onChange={(e) => updatePengalaman("merefleksi", e.target.value)}
                />
              </div>
            </div>

            <div className="border-hairline flex flex-col gap-2 rounded-md border p-4">
              <Label htmlFor="rpm-asesmen" className="text-[15px] font-semibold">
                4. Asesmen
              </Label>
              <Textarea
                id="rpm-asesmen"
                disabled={readOnly}
                placeholder="Rancangan asesmen awal, formatif proses, dan sumatif beserta tindak lanjutnya..."
                value={content.rpm_modul_ajar.asesmen}
                onChange={(e) => updateRpm({ asesmen: e.target.value })}
              />
            </div>
          </TabsContent>

          {/* TAB 2: LKPD */}
          <TabsContent value="lkpd" className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lkpd-judul">Judul LKPD</Label>
              <Input
                id="lkpd-judul"
                disabled={readOnly}
                placeholder="Mis. LKPD Penyelidikan Getaran & Gelombang"
                value={content.lkpd.judul}
                onChange={(e) =>
                  onChange({ ...content, lkpd: { ...content.lkpd, judul: e.target.value } })
                }
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lkpd-petunjuk">Petunjuk Belajar Peserta Didik</Label>
              <Textarea
                id="lkpd-petunjuk"
                disabled={readOnly}
                placeholder="Langkah kerja aman, alat bahan sederhana di kelas, dan waktu pengerjaan..."
                value={content.lkpd.petunjuk_belajar}
                onChange={(e) =>
                  onChange({
                    ...content,
                    lkpd: { ...content.lkpd, petunjuk_belajar: e.target.value },
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <h3 className="text-text-primary text-sm font-semibold">
                Daftar Aktivitas Siswa ({content.lkpd.aktivitas.length})
              </h3>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const nextNum = content.lkpd.aktivitas.length + 1;
                    onChange({
                      ...content,
                      lkpd: {
                        ...content.lkpd,
                        aktivitas: [
                          ...content.lkpd.aktivitas,
                          {
                            nomor: nextNum,
                            judul: `Aktivitas ${nextNum}`,
                            instruksi: "",
                            hasil_yang_diharapkan: "",
                          },
                        ],
                      },
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Aktivitas</span>
                </Button>
              )}
            </div>

            {content.lkpd.aktivitas.length === 0 ? (
              <div className="border-hairline bg-subtle/50 text-text-secondary rounded-md border p-4 text-xs">
                Belum ada aktivitas LKPD. Tambahkan aktivitas secara manual atau gunakan generator
                AI.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {content.lkpd.aktivitas.map((act, idx) => (
                  <div
                    key={idx}
                    className="border-hairline bg-subtle/30 flex flex-col gap-3 rounded-md border p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="brand" className="tabular-nums">
                        Aktivitas {idx + 1}
                      </Badge>
                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            const next = content.lkpd.aktivitas
                              .filter((_, i) => i !== idx)
                              .map((item, i) => ({ ...item, nomor: i + 1 }));
                            onChange({ ...content, lkpd: { ...content.lkpd, aktivitas: next } });
                          }}
                        >
                          <Trash2 className="text-danger-fg h-3.5 w-3.5" aria-hidden="true" />
                          <span className="text-danger-fg">Hapus</span>
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Judul Aktivitas</Label>
                      <Input
                        disabled={readOnly}
                        value={act.judul}
                        onChange={(e) => {
                          const next = [...content.lkpd.aktivitas];
                          next[idx] = { ...act, judul: e.target.value };
                          onChange({ ...content, lkpd: { ...content.lkpd, aktivitas: next } });
                        }}
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Instruksi Kerja</Label>
                      <Textarea
                        disabled={readOnly}
                        className="min-h-[72px]"
                        value={act.instruksi}
                        onChange={(e) => {
                          const next = [...content.lkpd.aktivitas];
                          next[idx] = { ...act, instruksi: e.target.value };
                          onChange({ ...content, lkpd: { ...content.lkpd, aktivitas: next } });
                        }}
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Hasil yang Diharapkan</Label>
                      <Textarea
                        disabled={readOnly}
                        className="min-h-[64px]"
                        value={act.hasil_yang_diharapkan}
                        onChange={(e) => {
                          const next = [...content.lkpd.aktivitas];
                          next[idx] = { ...act, hasil_yang_diharapkan: e.target.value };
                          onChange({ ...content, lkpd: { ...content.lkpd, aktivitas: next } });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* TAB 3: RUBRIK */}
          <TabsContent value="rubrik" className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rubrik-skala">Skala Penilaian</Label>
              <Input
                id="rubrik-skala"
                disabled={readOnly}
                value={content.rubrik.skala_penilaian}
                onChange={(e) =>
                  onChange({
                    ...content,
                    rubrik: { ...content.rubrik, skala_penilaian: e.target.value },
                  })
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                <h3 className="text-text-primary text-sm font-semibold">
                  Kriteria Penilaian ({content.rubrik.kriteria.length})
                </h3>
                <Badge
                  variant={rubrikTotalWeight === 100 ? "success" : "warning"}
                  className="tabular-nums"
                >
                  Total Bobot: {rubrikTotalWeight}%
                </Badge>
              </div>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onChange({
                      ...content,
                      rubrik: {
                        ...content.rubrik,
                        kriteria: [
                          ...content.rubrik.kriteria,
                          {
                            aspek: `Kriteria ${content.rubrik.kriteria.length + 1}`,
                            indikator_mahir: "",
                            indikator_cakap: "",
                            indikator_berkembang: "",
                            bobot_persen: 25,
                          },
                        ],
                      },
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Kriteria</span>
                </Button>
              )}
            </div>

            {content.rubrik.kriteria.length === 0 ? (
              <div className="border-hairline bg-subtle/50 text-text-secondary rounded-md border p-4 text-xs">
                Belum ada kriteria rubrik penilaian.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {content.rubrik.kriteria.map((crit, idx) => (
                  <div
                    key={idx}
                    className="border-hairline bg-subtle/30 flex flex-col gap-3 rounded-md border p-4"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                      <div className="flex flex-col gap-1 sm:col-span-8">
                        <Label className="text-xs">Aspek Penilaian</Label>
                        <Input
                          disabled={readOnly}
                          value={crit.aspek}
                          onChange={(e) => {
                            const next = [...content.rubrik.kriteria];
                            next[idx] = { ...crit, aspek: e.target.value };
                            onChange({ ...content, rubrik: { ...content.rubrik, kriteria: next } });
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-3">
                        <Label className="text-xs">Bobot (%)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          disabled={readOnly}
                          className="tabular-nums"
                          value={crit.bobot_persen}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            const next = [...content.rubrik.kriteria];
                            next[idx] = { ...crit, bobot_persen: val };
                            onChange({ ...content, rubrik: { ...content.rubrik, kriteria: next } });
                          }}
                        />
                      </div>
                      <div className="flex justify-end sm:col-span-1">
                        {!readOnly && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Hapus kriteria ${idx + 1}`}
                            onClick={() => {
                              const next = content.rubrik.kriteria.filter((_, i) => i !== idx);
                              onChange({
                                ...content,
                                rubrik: { ...content.rubrik, kriteria: next },
                              });
                            }}
                          >
                            <Trash2 className="text-danger-fg h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Indikator Mahir</Label>
                        <Textarea
                          disabled={readOnly}
                          className="min-h-[72px]"
                          value={crit.indikator_mahir}
                          onChange={(e) => {
                            const next = [...content.rubrik.kriteria];
                            next[idx] = { ...crit, indikator_mahir: e.target.value };
                            onChange({ ...content, rubrik: { ...content.rubrik, kriteria: next } });
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Indikator Cakap</Label>
                        <Textarea
                          disabled={readOnly}
                          className="min-h-[72px]"
                          value={crit.indikator_cakap}
                          onChange={(e) => {
                            const next = [...content.rubrik.kriteria];
                            next[idx] = { ...crit, indikator_cakap: e.target.value };
                            onChange({ ...content, rubrik: { ...content.rubrik, kriteria: next } });
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Indikator Berkembang</Label>
                        <Textarea
                          disabled={readOnly}
                          className="min-h-[72px]"
                          value={crit.indikator_berkembang}
                          onChange={(e) => {
                            const next = [...content.rubrik.kriteria];
                            next[idx] = { ...crit, indikator_berkembang: e.target.value };
                            onChange({ ...content, rubrik: { ...content.rubrik, kriteria: next } });
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* TAB 4: INSTRUMEN */}
          <TabsContent value="instrumen" className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="instrumen-ringkasan">Ringkasan Instrumen Asesmen</Label>
              <Textarea
                id="instrumen-ringkasan"
                disabled={readOnly}
                placeholder="Gambaran cakupan indikator penilaian formatif/sumatif dan keterkaitannya dengan CP..."
                value={content.instrumen.ringkasan}
                onChange={(e) =>
                  onChange({
                    ...content,
                    instrumen: { ...content.instrumen, ringkasan: e.target.value },
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <h3 className="text-text-primary text-sm font-semibold">
                Daftar Butir Instrumen ({content.instrumen.daftar_pertanyaan.length})
              </h3>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const nextNum = content.instrumen.daftar_pertanyaan.length + 1;
                    onChange({
                      ...content,
                      instrumen: {
                        ...content.instrumen,
                        daftar_pertanyaan: [
                          ...content.instrumen.daftar_pertanyaan,
                          {
                            nomor: nextNum,
                            jenis: "FORMATIF",
                            pertanyaan: "",
                            kunci_atau_panduan: "",
                          },
                        ],
                      },
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Butir</span>
                </Button>
              )}
            </div>

            {content.instrumen.daftar_pertanyaan.length === 0 ? (
              <div className="border-hairline bg-subtle/50 text-text-secondary rounded-md border p-4 text-xs">
                Belum ada butir instrumen penilaian.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {content.instrumen.daftar_pertanyaan.map((item, idx) => (
                  <div
                    key={idx}
                    className="border-hairline bg-subtle/30 flex flex-col gap-3 rounded-md border p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="tabular-nums">
                          Butir {idx + 1}
                        </Badge>
                        <Select
                          aria-label={`Jenis instrumen butir ${idx + 1}`}
                          disabled={readOnly}
                          value={item.jenis}
                          onChange={(e) => {
                            const next = [...content.instrumen.daftar_pertanyaan];
                            next[idx] = {
                              ...item,
                              jenis: e.target.value as CurriculumInstrumentKind,
                            };
                            onChange({
                              ...content,
                              instrumen: { ...content.instrumen, daftar_pertanyaan: next },
                            });
                          }}
                          className="h-8 w-36 text-xs"
                        >
                          {CURRICULUM_INSTRUMENT_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                              {INSTRUMENT_KIND_LABELS[kind]}
                            </option>
                          ))}
                        </Select>
                      </div>

                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            const next = content.instrumen.daftar_pertanyaan
                              .filter((_, i) => i !== idx)
                              .map((q, i) => ({ ...q, nomor: i + 1 }));
                            onChange({
                              ...content,
                              instrumen: { ...content.instrumen, daftar_pertanyaan: next },
                            });
                          }}
                        >
                          <Trash2 className="text-danger-fg h-3.5 w-3.5" aria-hidden="true" />
                          <span className="text-danger-fg">Hapus</span>
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Pertanyaan / Stimulus</Label>
                      <Textarea
                        disabled={readOnly}
                        className="min-h-[70px]"
                        value={item.pertanyaan}
                        onChange={(e) => {
                          const next = [...content.instrumen.daftar_pertanyaan];
                          next[idx] = { ...item, pertanyaan: e.target.value };
                          onChange({
                            ...content,
                            instrumen: { ...content.instrumen, daftar_pertanyaan: next },
                          });
                        }}
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label className="text-xs">Kunci Jawaban / Panduan Penskoran</Label>
                      <Textarea
                        disabled={readOnly}
                        className="min-h-[64px]"
                        value={item.kunci_atau_panduan}
                        onChange={(e) => {
                          const next = [...content.instrumen.daftar_pertanyaan];
                          next[idx] = { ...item, kunci_atau_panduan: e.target.value };
                          onChange({
                            ...content,
                            instrumen: { ...content.instrumen, daftar_pertanyaan: next },
                          });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* TAB 5: REFLEKSI */}
          <TabsContent value="refleksi" className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="refleksi-guru">Refleksi Guru (1 poin per baris)</Label>
              <Textarea
                id="refleksi-guru"
                disabled={readOnly}
                placeholder="Apakah tujuan pembelajaran tercapai? Bagian mana yang perlu penyesuaian?"
                value={content.refleksi.refleksi_guru.join("\n")}
                onChange={(e) =>
                  onChange({
                    ...content,
                    refleksi: {
                      ...content.refleksi,
                      refleksi_guru: e.target.value.split("\n"),
                    },
                  })
                }
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="refleksi-siswa">Refleksi Peserta Didik (1 poin per baris)</Label>
              <Textarea
                id="refleksi-siswa"
                disabled={readOnly}
                placeholder="Hal baru apa yang dipahami hari ini? Bagian mana yang masih membingungkan?"
                value={content.refleksi.refleksi_peserta_didik.join("\n")}
                onChange={(e) =>
                  onChange({
                    ...content,
                    refleksi: {
                      ...content.refleksi,
                      refleksi_peserta_didik: e.target.value.split("\n"),
                    },
                  })
                }
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="refleksi-rtl">Rencana Tindak Lanjut (Remedial &amp; Pengayaan)</Label>
              <Textarea
                id="refleksi-rtl"
                disabled={readOnly}
                placeholder="Strategi pendampingan bagi siswa yang belum tuntas KKTP dan tantangan lanjutan bagi siswa mahir..."
                value={content.refleksi.rencana_tindak_lanjut}
                onChange={(e) =>
                  onChange({
                    ...content,
                    refleksi: {
                      ...content.refleksi,
                      rencana_tindak_lanjut: e.target.value,
                    },
                  })
                }
              />
            </div>
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}
