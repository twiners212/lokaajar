"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";
import type { StaffRole } from "@/db/schema/types";

interface SubTabItem {
  id: string;
  label: string;
  href: string;
  isActive: boolean;
  disabled?: boolean;
  badgeText?: string;
}

export interface ContextualSubTabsProps {
  activeRole: StaffRole;
}

/**
 * Level 2 Contextual Sub-Navigation bar (44px height) rendered below the Global Topbar
 * for Curriculum, Bank Soal & Ujian, and School Settings routes per DESIGN.md §3.1.
 */
export function ContextualSubTabs({ activeRole }: ContextualSubTabsProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  let navLabel = "";
  let items: SubTabItem[] = [];

  if (pathname.startsWith("/kurikulum")) {
    navLabel = "Kurikulum & Dokumen";
    items = [
      {
        id: "referensi-cp",
        label: "Referensi CP 13/2025",
        href: "/kurikulum/referensi-cp",
        isActive: pathname === "/kurikulum/referensi-cp",
      },
      {
        id: "dokumen-saya",
        label: "Dokumen Saya",
        href: "/kurikulum/referensi-cp",
        isActive: false,
        disabled: true,
        badgeText: "M3",
      },
      {
        id: "pustaka-bersama",
        label: "Pustaka Bersama",
        href: "/kurikulum/referensi-cp",
        isActive: false,
        disabled: true,
        badgeText: "M3",
      },
    ];
  } else if (pathname.startsWith("/bank-soal")) {
    navLabel = "Bank Soal & Ujian";
    items = [
      {
        id: "bank-soal",
        label: "Bank Soal",
        href: "/bank-soal",
        isActive: pathname === "/bank-soal",
      },
      {
        id: "ujian-kelas",
        label: "Ujian Kelas",
        href: "/bank-soal",
        isActive: false,
        disabled: true,
        badgeText: "M4",
      },
      {
        id: "pts-pas",
        label: "PTS/PAS Sekolah",
        href: "/bank-soal",
        isActive: false,
        disabled: true,
        badgeText: "M4",
      },
    ];
  } else if (pathname.startsWith("/pengaturan") && activeRole === "SCHOOL_ADMIN") {
    const activeTab = searchParams.get("tab") ?? "identitas";
    navLabel = "Pengaturan Sekolah";
    items = [
      {
        id: "identitas",
        label: "Identitas & Kop",
        href: "/pengaturan?tab=identitas",
        isActive: activeTab === "identitas",
      },
      {
        id: "guru",
        label: "Guru & Peran",
        href: "/pengaturan?tab=guru",
        isActive: activeTab === "guru",
      },
      {
        id: "kelas-siswa",
        label: "Kelas & Siswa",
        href: "/pengaturan?tab=kelas-siswa",
        isActive: activeTab === "kelas-siswa",
      },
      {
        id: "langganan",
        label: "Langganan & Kuota",
        href: "/pengaturan?tab=langganan",
        isActive: activeTab === "langganan",
      },
      {
        id: "privasi",
        label: "Privasi & Data",
        href: "/pengaturan?tab=privasi",
        isActive: activeTab === "privasi",
      },
    ];
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label={navLabel} className="border-hairline bg-elevated h-11 border-b">
      <div className="mx-auto flex h-full max-w-7xl items-stretch gap-6 overflow-x-auto px-4 sm:px-6">
        {items.map((item) => {
          if (item.disabled) {
            return (
              <span
                key={item.id}
                aria-disabled="true"
                className="text-text-secondary/60 inline-flex cursor-not-allowed items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium whitespace-nowrap"
              >
                <span>{item.label}</span>
                {item.badgeText && (
                  <span className="border-hairline bg-subtle text-text-secondary rounded border px-1 py-0.5 text-[10px] font-medium">
                    {item.badgeText}
                  </span>
                )}
              </span>
            );
          }

          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={item.isActive ? "page" : undefined}
              className={cn(
                "inline-flex items-center border-b-2 text-[13px] whitespace-nowrap transition-colors duration-100",
                item.isActive
                  ? "border-brand text-brand font-semibold"
                  : "text-text-secondary hover:text-text-primary border-transparent font-medium"
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
