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
}

/**
 * Explicit 4-state sync indicator (`DESIGN.md` §5.1) using icon + color + text.
 */
export function SyncStatusPill({
  state,
  pendingCount,
  graceRemainingSeconds = 0,
}: SyncStatusPillProps) {
  if (state === "grace") {
    const isUrgent = graceRemainingSeconds <= 10;
    return (
      <span
        role="status"
        data-testid="sync-status-pill"
        data-sync-state="grace"
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums ${
          isUrgent
            ? "bg-danger-bg text-danger-fg border-danger/40"
            : "bg-warning-bg text-warning-fg border-warning/40"
        }`}
      >
        <ClockAlertIcon className="h-3.5 w-3.5 shrink-0" />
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
        className="bg-warning-bg text-warning-fg border-warning/40 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums"
      >
        <WifiOffIcon className="h-3.5 w-3.5 shrink-0" />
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
        className="bg-subtle text-text-secondary border-hairline inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
      >
        <SyncSpinIcon className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>Menyimpan...</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      data-testid="sync-status-pill"
      data-sync-state="synced"
      className="bg-success-bg text-success-fg border-success/30 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
    >
      <CloudDoneIcon className="h-3.5 w-3.5 shrink-0" />
      <span>Tersinkron</span>
    </span>
  );
}
