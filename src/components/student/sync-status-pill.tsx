"use client";

import * as React from "react";
import {
  ClockAlertIcon,
  CloudDoneIcon,
  SyncSpinIcon,
  WifiOffIcon,
} from "@/components/student/icons";

export type StudentSyncVisualState = "synced" | "syncing" | "offline" | "grace";

export interface SyncStatusPillProps {
  state: StudentSyncVisualState;
  pendingCount: number;
  graceRemainingSeconds?: number;
  /**
   * Zero-chrome compact variant for the 48px single-row exam header (`GM-11`).
   * Preserves the exact `data-testid`, `data-sync-state`, and text payload used
   * by Playwright E2E (`TEST-004`), only trimming visual bulk at small screens.
   */
  compact?: boolean;
}

/**
 * Explicit 4-state sync indicator (`DESIGN.md` §5.1) using icon + color + text.
 * Status is never conveyed by color alone (`NFR-006`).
 */
export function SyncStatusPill({
  state,
  pendingCount,
  graceRemainingSeconds = 0,
  compact = false,
}: SyncStatusPillProps) {
  const baseClass =
    "inline-flex items-center rounded-full border font-medium tabular-nums whitespace-nowrap";
  const sizeClass = compact ? "gap-1 px-2 py-0.5 text-[11px]" : "gap-1.5 px-2.5 py-1 text-xs";
  const iconClass = compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0";

  if (state === "grace") {
    const isUrgent = graceRemainingSeconds <= 10;
    return (
      <span
        role="status"
        data-testid="sync-status-pill"
        data-sync-state="grace"
        className={`${baseClass} ${sizeClass} ${
          isUrgent
            ? "bg-danger-bg text-danger-fg border-danger/40"
            : "bg-warning-bg text-warning-fg border-warning/40"
        }`}
      >
        <ClockAlertIcon className={iconClass} />
        <span>Waktu Habis — Menyinkronkan ({Math.max(0, graceRemainingSeconds)} dtk)</span>
      </span>
    );
  }

  if (state === "offline") {
    return (
      <span
        role="status"
        data-testid="sync-status-pill"
        data-sync-state="offline"
        className={`${baseClass} ${sizeClass} bg-warning-bg text-warning-fg border-warning/40`}
      >
        <WifiOffIcon className={iconClass} />
        <span>
          {pendingCount > 0
            ? `Tersimpan di HP — Menunggu Sinyal (${pendingCount} tertunda)`
            : "Tersimpan di HP — Menunggu Sinyal"}
        </span>
      </span>
    );
  }

  if (state === "syncing") {
    return (
      <span
        role="status"
        data-testid="sync-status-pill"
        data-sync-state="syncing"
        className={`${baseClass} ${sizeClass} bg-subtle text-text-secondary border-hairline`}
      >
        <SyncSpinIcon className={`${iconClass} animate-spin`} />
        <span>Menyimpan...</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      data-testid="sync-status-pill"
      data-sync-state="synced"
      className={`${baseClass} ${sizeClass} bg-success-bg text-success-fg border-success/30`}
    >
      <CloudDoneIcon className={iconClass} />
      <span>Tersinkron</span>
    </span>
  );
}
