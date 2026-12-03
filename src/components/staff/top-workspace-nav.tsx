"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  Home,
  LogOut,
  Menu,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { StaffRole } from "@/db/schema/types";
import {
  ApiClientError,
  fetchApiJson,
  ROLE_FULL_LABELS,
  ROLE_LABELS,
  type StaffTenantContext,
} from "./providers";

interface PillarNavItem {
  id: "kurikulum" | "bank-soal" | "analisis" | "permainan";
  label: string;
  href: string;
  matchPrefixes: readonly string[];
  pilarParam?: string;
}

const PILLAR_ITEMS: readonly PillarNavItem[] = [
  {
    id: "kurikulum",
    label: "Kurikulum & Dokumen",
    href: "/kurikulum/dokumen",
    matchPrefixes: ["/kurikulum"],
  },
  {
    id: "bank-soal",
    label: "Bank Soal & Ujian",
    href: "/bank-soal",
    matchPrefixes: ["/bank-soal", "/ujian"],
  },
  {
    id: "analisis",
    label: "Analisis & Nilai",
    href: "/analisis",
    matchPrefixes: ["/analisis", "/nilai"],
    pilarParam: "analisis",
  },
  {
    id: "permainan",
    label: "Permainan Kelas",
    href: "/permainan",
    matchPrefixes: ["/permainan"],
  },
];

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LA";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export interface TopWorkspaceNavProps {
  context: StaffTenantContext;
  onOpenCommandPalette: () => void;
  onRoleSwitched?: (nextRole: StaffRole) => void;
}

/**
 * Level 1 Global Topbar (56px height) with 4-pillar navigation, Ctrl+K trigger,
 * AI Quota pill, Role Switcher, ThemeToggle, and Profile/Settings menu.
 */
export function TopWorkspaceNav({
  context,
  onOpenCommandPalette,
  onRoleSwitched,
}: TopWorkspaceNavProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [roleError, setRoleError] = React.useState<string | null>(null);
  const [signingOut, setSigningOut] = React.useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);

  const activePilarParam = searchParams.get("pilar");

  React.useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname, activePilarParam]);

  React.useEffect(() => {
    if (!mobileDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileDrawerOpen]);

  const switchRoleMutation = useMutation({
    mutationFn: async (role: StaffRole) => {
      return fetchApiJson<{
        active_tenant_id: string;
        active_role: StaffRole;
        available_roles: StaffRole[];
      }>("/api/v1/auth/switch-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
    },
    onSuccess: async (data) => {
      setRoleError(null);
      onRoleSwitched?.(data.active_role);
      queryClient.setQueryData<StaffTenantContext>(["tenant-me"], (prev) => {
        const base = prev ?? context;
        return {
          ...base,
          user: {
            ...base.user,
            active_role: data.active_role,
            available_roles: data.available_roles,
          },
        };
      });
      await queryClient.invalidateQueries({ queryKey: ["tenant-me"] });
      router.refresh();
    },
    onError: (err) => {
      setRoleError(err instanceof ApiClientError ? err.message : "Gagal mengganti peran aktif.");
    },
  });

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      const res = await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setRoleError("Gagal keluar dari sesi server; mengalihkan ke halaman masuk.");
      }
    } catch {
      setRoleError("Koneksi terputus saat keluar; mengalihkan ke halaman masuk.");
    } finally {
      queryClient.clear();
      router.push("/masuk");
      router.refresh();
      setSigningOut(false);
    }
  };

  const aiBalance = context.subscription?.ai_units_balance ?? 0;
  const aiMonthly = context.subscription?.monthly_ai_units ?? 0;
  const otherRoles = context.user.available_roles.filter(
    (role) => role !== context.user.active_role
  );
  const canAccessSettings =
    context.user.active_role === "SCHOOL_ADMIN" ||
    context.user.available_roles.includes("SCHOOL_ADMIN");

  return (
    <header className="border-hairline bg-elevated sticky top-0 z-30 border-b">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
        {/* Left: LokaAjar logo + active school name */}
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/beranda" className="flex min-h-11 shrink-0 items-center gap-2 lg:min-h-0">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect width="28" height="28" rx="6" fill="#1E40AF" />
              <rect x="6" y="7" width="7" height="14" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="7" width="7" height="6" rx="1.5" fill="#FFFFFF" />
              <rect x="15" y="15" width="7" height="6" rx="1.5" fill="#93C5FD" />
            </svg>
            <span className="text-text-primary text-base font-semibold tracking-tight">
              LokaAjar
            </span>
          </Link>
          <span
            title={context.tenant.name}
            className="border-hairline bg-subtle text-text-primary hidden max-w-[160px] truncate rounded-full border px-2.5 py-0.5 text-xs font-medium xl:inline-flex"
          >
            {context.tenant.name}
          </span>
        </div>

        {/* Center: 4 horizontal pillars */}
        <nav aria-label="Pilar Ruang Kerja" className="hidden items-center gap-4 lg:flex xl:gap-5">
          {PILLAR_ITEMS.map((pillar) => {
            const isActive =
              pillar.matchPrefixes.some((prefix) => pathname.startsWith(prefix)) ||
              (pathname === "/beranda" && pillar.pilarParam === activePilarParam);
            return (
              <Link
                key={pillar.id}
                href={pillar.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "text-[13px] font-medium whitespace-nowrap transition-colors duration-100",
                  isActive
                    ? "text-brand font-semibold"
                    : "text-text-secondary hover:text-text-primary"
                )}
              >
                {pillar.label}
              </Link>
            );
          })}
        </nav>

        {/* Right utility cluster */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="border-hairline bg-subtle text-text-secondary hover:text-text-primary hidden h-9 items-center gap-2 rounded-md border px-2.5 text-xs transition-colors duration-100 md:inline-flex"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Cari dokumen, referensi CP, atau pengaturan </span>
            <kbd className="border-hairline bg-elevated text-text-primary rounded border px-1.5 py-0.5 text-[11px] font-medium">
              Ctrl+K
            </kbd>
          </button>

          <Badge
            variant="brand"
            className="border-hairline border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap tabular-nums sm:px-2.5 sm:py-1 sm:text-xs"
            title="Sisa kuota AI bulan aktif"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {aiBalance}/{aiMonthly} AI
            </span>
          </Badge>

          {/* Working Role Switcher (desktop lg+; below lg lives inside mobile drawer) */}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={switchRoleMutation.isPending}
              className="border-hairline bg-elevated text-text-primary hover:bg-subtle hidden h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100 disabled:opacity-60 lg:inline-flex"
            >
              <span>
                Peran:{" "}
                <strong className="font-semibold">{ROLE_LABELS[context.user.active_role]}</strong>
              </span>
              {otherRoles.length > 0 && (
                <span className="bg-info-bg text-info-fg hidden rounded-full px-1.5 py-0.5 text-[11px] font-medium xl:inline-block">
                  +{otherRoles.length}
                </span>
              )}
              <ChevronDown className="text-text-secondary h-3.5 w-3.5" aria-hidden="true" />
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Ganti Peran Sesi Aktif</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {context.user.available_roles.map((role) => {
                const isCurrent = role === context.user.active_role;
                return (
                  <DropdownMenuItem
                    key={role}
                    active={isCurrent}
                    disabled={switchRoleMutation.isPending}
                    onClick={() => {
                      if (!isCurrent) {
                        switchRoleMutation.mutate(role);
                      }
                    }}
                  >
                    <span>{ROLE_FULL_LABELS[role]}</span>
                    {isCurrent && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                  </DropdownMenuItem>
                );
              })}
              {roleError && (
                <div className="text-danger-fg px-3 py-1.5 text-xs" role="alert">
                  {roleError}
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <ThemeToggle className="h-11 w-11 lg:h-9 lg:w-9" />

          {/* Profile / Settings Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex h-11 w-11 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-100 lg:h-9 lg:w-9">
              <span className="sr-only">Menu profil {context.user.name} (</span>
              <span>{getUserInitials(context.user.name)}</span>
              <span className="sr-only">)</span>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-64">
              <div className="px-3 py-2">
                <p className="text-text-primary truncate text-sm font-semibold">
                  {context.user.name}
                </p>
                <p className="text-text-secondary truncate text-xs">{context.user.email}</p>
                <p className="text-brand mt-1 text-[11px] font-medium">
                  Aktif: {ROLE_FULL_LABELS[context.user.active_role]}
                </p>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => router.push("/beranda")}>
                <span className="inline-flex items-center gap-2">
                  <Home className="h-4 w-4" aria-hidden="true" />
                  Beranda Kerja
                </span>
              </DropdownMenuItem>
              {canAccessSettings && (
                <DropdownMenuItem
                  onClick={async () => {
                    if (context.user.active_role !== "SCHOOL_ADMIN") {
                      try {
                        await switchRoleMutation.mutateAsync("SCHOOL_ADMIN");
                      } catch {
                        return;
                      }
                    }
                    router.push("/pengaturan");
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    Pengaturan Sekolah
                  </span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="text-danger-fg hover:bg-danger-bg"
              >
                <span className="inline-flex items-center gap-2">
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {signingOut ? "Keluar..." : "Keluar"}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Hamburger Drawer Toggle (<lg) */}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen((prev) => !prev)}
            aria-expanded={mobileDrawerOpen}
            aria-controls="staff-mobile-drawer"
            aria-label={mobileDrawerOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
            className="border-hairline bg-elevated text-text-primary hover:bg-subtle inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border transition-colors duration-150 lg:hidden"
          >
            {mobileDrawerOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Slide-down Mobile Navigation Drawer (<lg) */}
      <div
        id="staff-mobile-drawer"
        aria-hidden={!mobileDrawerOpen}
        className={cn(
          "bg-elevated grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out lg:hidden",
          mobileDrawerOpen
            ? "border-hairline visible grid-rows-[1fr] border-t opacity-100"
            : "pointer-events-none invisible grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="overflow-hidden">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6">
            {/* School Name & Active Role */}
            <div className="border-hairline bg-subtle/60 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-text-secondary text-[11px] font-medium">Sekolah Aktif</p>
                <p className="text-text-primary truncate text-sm font-semibold">
                  {context.tenant.name}
                </p>
              </div>
              <Badge variant="brand" className="shrink-0">
                {ROLE_FULL_LABELS[context.user.active_role]}
              </Badge>
            </div>

            {/* Quick Search Button */}
            <button
              type="button"
              onClick={() => {
                setMobileDrawerOpen(false);
                onOpenCommandPalette();
              }}
              className="border-hairline bg-subtle text-text-primary hover:border-brand/60 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border px-3.5 text-sm font-medium transition-colors duration-150"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="text-text-secondary h-4 w-4" aria-hidden="true" />
                <span>Pencarian Cepat Dokumen &amp; Menu</span>
              </span>
              <kbd className="border-hairline bg-elevated text-text-secondary rounded border px-1.5 py-0.5 text-[11px] font-medium">
                Ctrl+K
              </kbd>
            </button>

            {/* 4 Workspace Pillar Links */}
            <nav aria-label="Navigasi Pilar Mobile" className="flex flex-col gap-1">
              {PILLAR_ITEMS.map((pillar) => {
                const isActive =
                  pillar.matchPrefixes.some((prefix) => pathname.startsWith(prefix)) ||
                  (pathname === "/beranda" && pillar.pilarParam === activePilarParam);
                return (
                  <Link
                    key={pillar.id}
                    href={pillar.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={cn(
                      "flex min-h-11 items-center rounded-md border px-3.5 text-sm transition-colors duration-150",
                      isActive
                        ? "border-brand/30 bg-brand-tint text-brand font-semibold"
                        : "text-text-primary hover:bg-subtle border-transparent font-medium"
                    )}
                  >
                    {pillar.label}
                  </Link>
                );
              })}
            </nav>

            {/* Inline Role Switcher Buttons */}
            <div className="border-hairline flex flex-col gap-2 border-t pt-3">
              <span className="text-text-secondary text-xs font-semibold">
                Ganti Peran Sesi Aktif
              </span>
              <div className="flex flex-wrap gap-2">
                {context.user.available_roles.map((role) => {
                  const isCurrent = role === context.user.active_role;
                  return (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={isCurrent}
                      disabled={switchRoleMutation.isPending}
                      onClick={() => {
                        if (!isCurrent) {
                          switchRoleMutation.mutate(role);
                        }
                      }}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors duration-150 disabled:opacity-60",
                        isCurrent
                          ? "border-brand bg-brand-tint text-brand"
                          : "border-hairline bg-elevated text-text-primary hover:bg-subtle"
                      )}
                    >
                      {isCurrent && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>{ROLE_FULL_LABELS[role]}</span>
                    </button>
                  );
                })}
              </div>
              {roleError && (
                <div className="text-danger-fg text-xs" role="alert">
                  {roleError}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
