import * as React from "react";

import { cn } from "@/lib/utils";

import { EditorialFigureImage } from "./EditorialFigureImage";

export type BackgroundFigureVariant = "standing" | "hijab" | "phone" | "book";

/**
 * Panoramic monochrome editorial-ink school crowd backdrop for the desktop hero stage.
 */
export function CrowdBackdropFigure({ className }: { className?: string }) {
  return (
    <EditorialFigureImage
      src="/images/landing/crowd-backdrop.webp"
      width={1280}
      height={316}
      className={cn("h-auto w-full object-bottom", className)}
    />
  );
}

/**
 * Lightweight cropped background silhouette helper for secondary decorative accents.
 */
export function BackgroundFigure({
  className,
}: {
  variant?: BackgroundFigureVariant;
  className?: string;
}) {
  return (
    <EditorialFigureImage
      src="/images/landing/crowd-backdrop.webp"
      width={1280}
      height={316}
      className={cn("h-full w-auto max-w-none object-cover object-left-bottom", className)}
    />
  );
}
