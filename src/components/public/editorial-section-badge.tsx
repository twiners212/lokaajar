import * as React from "react";

import { cn } from "@/lib/utils";

export interface EditorialSectionBadgeProps {
  number: "01" | "02" | "03" | "04" | "05";
  label: string;
  tone?: "default" | "on-dark";
  className?: string;
}

/**
 * Numbered editorial section badge (01-05) pairing a monospace numeric chip with an uppercase label.
 */
export function EditorialSectionBadge({
  number,
  label,
  tone = "default",
  className,
}: EditorialSectionBadgeProps) {
  const isOnDark = tone === "on-dark";

  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-1.5 py-1 pr-3.5",
        isOnDark
          ? "dark:border-hairline dark:bg-elevated border-white/25 bg-white/10"
          : "border-hairline bg-elevated shadow-none",
        className
      )}
    >
      <span
        className={cn(
          "inline-flex h-6 min-w-7 items-center justify-center rounded-full px-2 font-mono text-xs font-bold tracking-normal tabular-nums",
          isOnDark
            ? "dark:bg-brand dark:text-primary-foreground bg-brand text-primary-foreground"
            : "bg-brand text-primary-foreground"
        )}
      >
        {number}
      </span>
      <span
        className={cn(
          "text-[11px] font-bold tracking-wider uppercase",
          isOnDark ? "dark:text-text-primary text-white" : "text-brand-on-tint"
        )}
      >
        {label}
      </span>
    </div>
  );
}
