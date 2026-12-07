import * as React from "react";

import { cn } from "@/lib/utils";

const GERBANG_LA_STANDARD_PATH =
  "M38 28 H70 V188 H218 Q228 188 228 198 V218 Q228 228 218 228 H38 Q28 228 28 218 V38 Q28 28 38 28 Z M143 28 H183 L220 166 H189.8 L183.4 142 H142.6 L136.2 166 H106 Z M148.5 120 H177.5 L163 66 Z";

const GERBANG_LA_SMALL_PATH =
  "M38 24 H74 V184 H220 Q230 184 230 194 V218 Q230 228 220 228 H38 Q28 228 28 218 V34 Q28 24 38 24 Z M141 24 H185 L221 158 H189 L183 136 H143 L137 158 H105 Z M148.5 114 H177.5 L163 60 Z";

export interface LokaAjarLogoMarkProps {
  /** Pixel width and height when rendered at a fixed size. Omit when sizing via Tailwind classes. */
  size?: number;
  /** Optical geometry cut; defaults to "small" when size <= 24 for crisp small-size legibility. */
  variant?: "default" | "small";
  className?: string;
}

/**
 * Official LokaAjar brand symbol ("Gerbang LA") following Editorial Academic Clarity tokens.
 * Uses currentColor so Light Mode (#1E40AF) and Dark Mode (#7CB8FF) adapt automatically.
 */
export function LokaAjarLogoMark({ size, variant, className }: LokaAjarLogoMarkProps) {
  const resolvedVariant = variant ?? (size !== undefined && size <= 24 ? "small" : "default");
  const pathData = resolvedVariant === "small" ? GERBANG_LA_SMALL_PATH : GERBANG_LA_STANDARD_PATH;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={cn("text-brand shrink-0", className)}
    >
      <path fill="currentColor" fillRule="evenodd" d={pathData} />
    </svg>
  );
}
