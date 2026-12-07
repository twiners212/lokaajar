"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Gamepad2,
  Home,
  Library,
  Lock,
  MonitorCheck,
  Search,
  Settings,
  ShieldCheck,
  Users,
  GraduationCap,
  CornerDownLeft,
} from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { StaffRole } from "@/db/schema/types";

interface CommandItem {
  id: string;
  label: string;
  description: string;
  href: string;
  group:
    | "Navigasi Utama"
    | "Kurikulum"
    | "Bank Soal & Ujian"
    | "Analisis & Nilai"
    | "Permainan Kelas"
    | "Pengaturan Sekolah";
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const COMMAND_ITEMS: readonly CommandItem[] = [
  {
    id: "beranda",
    label: "Beranda Kerja",
    description: "Ringkasan aksi cepat, kuota AI, dan status sekolah",
    href: "/beranda",
    group: "Navigasi Utama",
    keywords: "beranda home dashboard task hub kuota",
    icon: Home,
  },
  {
    id: "dokumen-saya",
    label: "Dokumen Saya (Generator & Editor Kurikulum)",
    description: "Susun Prota, Promes, ATP, RPM/Modul Ajar, & LKPD serta ekspor Word/PDF",
    href: "/kurikulum/dokumen",
    group: "Kurikulum",
    keywords:
      "dokumen saya prota promes atp rpm modul ajar lkpd kurikulum generator ai word docx pdf",
    icon: FileText,
  },
  {
    id: "pustaka-bersama",
    label: "Pustaka Bersama Sekolah",
    description: "Jelajahi & salin perangkat ajar yang dibagikan guru sejawat",
    href: "/kurikulum/pustaka-bersama",
    group: "Kurikulum",
    keywords: "pustaka bersama shared library salin clone perangkat ajar modul guru",
    icon: Library,
  },
  {
    id: "referensi-cp",
    label: "Referensi CP Permendikdasmen 13/2025",
    description: "Cari Capaian Pembelajaran & 8 Dimensi Profil Lulusan (0 kuota AI)",
    href: "/kurikulum/referensi-cp",
    group: "Kurikulum",
    keywords: "kurikulum cp capaian pembelajaran permendikdasmen dimensi profil lulusan fase",
    icon: BookOpen,
  },
  {
    id: "bank-soal",
    label: "Bank Soal & Impor Word/Excel",
    description: "Kelola soal 4 tipe, impor .xlsx/.docx (0 kuota AI), dan draf soal AI",
    href: "/bank-soal",
    group: "Bank Soal & Ujian",
    keywords:
      "bank soal pertanyaan pilihan ganda isian singkat menjodohkan esai impor excel word ai",
    icon: ClipboardCheck,
  },
  {
    id: "ujian-kelas",
    label: "Ujian Kelas & Pengawasan Langsung",
    description:
      "Konfigurasi sesi ujian tahan sinyal, terbitkan kode/QR/PIN, & layar pantau pengawas",
    href: "/ujian",
    group: "Bank Soal & Ujian",
    keywords: "ujian kelas sesi pantau pengawas proktor kode pin qr token 3-strike strict mode",
    icon: MonitorCheck,
  },
  {
    id: "pts-pas-sekolah",
    label: "PTS/PAS Sekolah",
    description:
      "Orkestrasi ruang PTS/PAS, rotasi token 6 karakter, & cetak Kartu Peserta/Daftar Hadir/Berita Acara",
    href: "/ujian/pts-pas",
    group: "Bank Soal & Ujian",
    keywords:
      "pts pas sekolah orkestrasi ruang pengawas token kartu peserta daftar hadir berita acara",
    icon: ShieldCheck,
  },
  {
    id: "analisis-butir",
    label: "Analisis Butir Soal (CTT & Koreksi Esai)",
    description:
      "Rekap nilai ujian, koreksi esai manual, tingkat kesukaran P, daya beda D, & remedial KKTP",
    href: "/analisis",
    group: "Analisis & Nilai",
    keywords: "analisis butir soal ctt psikometri kr20 alpha koreksi esai remedial kktp pengecoh",
    icon: BarChart3,
  },
  {
    id: "buku-nilai",
    label: "Buku Nilai & e-Rapor",
    description:
      "Grid nilai per kelas & mapel, tarik nilai ujian online, & ekspor Excel format e-Rapor",
    href: "/nilai",
    group: "Analisis & Nilai",
    keywords: "buku nilai erapor e-rapor rapor spreadsheet kolom bobot kktp excel ekspor",
    icon: FileSpreadsheet,
  },
  {
    id: "presensi-kelas",
    label: "Presensi Kelas",
    description:
      "Catat kehadiran pertemuan (H/S/I/A), riwayat sesi, & persentase kehadiran semester",
    href: "/nilai/presensi",
    group: "Analisis & Nilai",
    keywords: "presensi absensi kehadiran hadir sakit izin alpa pertemuan kelas",
    icon: CalendarCheck,
  },
  {
    id: "permainan-kelas",
    label: "Permainan Kelas (Kuis, Tarik Tambang, Tantangan)",
    description:
      "Luncurkan Kuis Serentak, Tarik Tambang Tim, atau Tantangan Kelas dengan proyektor 16:9",
    href: "/permainan",
    group: "Permainan Kelas",
    keywords:
      "permainan kelas game kuis serentak tarik tambang tim tantangan kelas bos proyektor layar terbagi",
    icon: Gamepad2,
  },
  {
    id: "settings-identitas",
    label: "Pengaturan: Identitas & Kop Surat",
    description: "Ubah nama sekolah, NPSN, kepala sekolah, logo kop, & tahun ajaran",
    href: "/pengaturan?tab=identitas",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan identitas sekolah kop surat logo npsn tahun ajaran",
    icon: Building2,
    adminOnly: true,
  },
  {
    id: "settings-guru",
    label: "Pengaturan: Guru & Peran",
    description: "Kelola akun staf, multi-peran (Admin/Guru/Pengawas), & kode gabung",
    href: "/pengaturan?tab=guru",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan guru staf peran role admin proctor kode gabung",
    icon: Users,
    adminOnly: true,
  },
  {
    id: "settings-kelas-siswa",
    label: "Pengaturan: Kelas, Mapel & Impor Siswa",
    description: "Kelola rombongan belajar, mata pelajaran, siswa, & wizard impor .xlsx",
    href: "/pengaturan?tab=kelas-siswa",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan kelas rombel mapel mata pelajaran siswa excel xlsx impor",
    icon: GraduationCap,
    adminOnly: true,
  },
  {
    id: "settings-langganan",
    label: "Pengaturan: Langganan, Kuota AI & SPJ",
    description:
      "Kelola paket langganan, top-up +100 unit AI, checkout sandbox/demo, & unduh SPJ PDF",
    href: "/pengaturan?tab=langganan",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan langganan paket kuota ai topup spj invoice kwitansi penawaran bayar",
    icon: CreditCard,
    adminOnly: true,
  },
  {
    id: "settings-privasi",
    label: "Pengaturan: Privasi & Data Sekolah (UU PDP)",
    description: "Unduh School DPA PDF, ekspor arsip data sekolah JSON, & hapus tenant (7 hari)",
    href: "/pengaturan?tab=privasi",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan privasi data uu pdp dpa ekspor arsip hapus sekolah right to erasure",
    icon: Lock,
    adminOnly: true,
  },
  {
    id: "settings-root",
    label: "Semua Pengaturan Sekolah",
    description: "Buka halaman pengaturan administrasi sekolah",
    href: "/pengaturan",
    group: "Pengaturan Sekolah",
    keywords: "pengaturan settings sekolah",
    icon: Settings,
    adminOnly: true,
  },
];

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeRole: StaffRole;
}

/**
 * Keyboard-driven command palette (`Ctrl+K` / `Cmd+K`, `Esc` to close) for staff navigation.
 */
export function CommandPalette({ open, onOpenChange, activeRole }: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const visibleItems = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return COMMAND_ITEMS.filter((item) => {
      if (item.adminOnly && activeRole !== "SCHOOL_ADMIN") {
        return false;
      }
      if (!normalized) return true;
      return (
        item.label.toLowerCase().includes(normalized) ||
        item.description.toLowerCase().includes(normalized) ||
        item.keywords.toLowerCase().includes(normalized)
      );
    });
  }, [query, activeRole]);

  React.useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [open, onOpenChange]);

  React.useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  React.useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const navigateTo = React.useCallback(
    (href: string) => {
      onOpenChange(false);
      router.push(href);
    },
    [onOpenChange, router]
  );

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (visibleItems.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % visibleItems.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = visibleItems[selectedIndex];
      if (target) {
        navigateTo(target.href);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0" hideCloseButton>
        <DialogTitle className="sr-only">Pencarian Cepat Ruang Kerja LokaAjar</DialogTitle>
        <DialogDescription className="sr-only">
          Ketik untuk melompat ke beranda, referensi kurikulum CP 13/2025, atau pengaturan sekolah.
        </DialogDescription>

        <div className="border-hairline flex items-center gap-2 border-b px-4 py-3">
          <Search className="text-text-secondary h-4 w-4 shrink-0" aria-hidden="true" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Cari halaman, referensi CP 13/2025, atau pengaturan..."
            aria-label="Cari perintah atau halaman"
            className="h-8 border-0 bg-transparent px-0 text-sm focus-visible:ring-0"
          />
          <kbd className="border-hairline bg-subtle text-text-secondary rounded border px-1.5 py-0.5 text-[11px] font-medium">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Hasil navigasi">
          {visibleItems.length === 0 ? (
            <div className="text-text-secondary px-4 py-8 text-center text-sm">
              Tidak ada menu yang cocok dengan pencarian &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {visibleItems.map((item, idx) => {
                const Icon = item.icon;
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => navigateTo(item.href)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left transition-colors duration-100",
                      isSelected
                        ? "bg-brand-tint text-brand-on-tint"
                        : "text-text-primary hover:bg-subtle"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                          isSelected
                            ? "border-brand/30 bg-elevated text-brand"
                            : "border-hairline bg-subtle text-text-secondary"
                        )}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{item.label}</div>
                        <div className="text-text-secondary truncate text-xs">
                          {item.description}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <CornerDownLeft className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-hairline bg-subtle text-text-secondary flex items-center justify-between border-t px-4 py-2 text-xs">
          <span>Gunakan panah ↑↓ dan Enter untuk membuka</span>
          <span className="tabular-nums">Ctrl+K / Cmd+K</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
