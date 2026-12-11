import * as React from "react";

import { cn } from "@/lib/utils";

export interface EditorialFigureImageProps {
  src: string;
  width: number;
  height: number;
  priority?: boolean;
  className?: string;
}

/**
 * Shared responsive image wrapper for monochrome editorial-ink landing illustrations.
 * Adapts cleanly to Light (#FAF9F6) and Dark (#0F141E) modes without vector-stickman artifacts.
 */
export function EditorialFigureImage({
  src,
  width,
  height,
  priority = false,
  className,
}: EditorialFigureImageProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      width={width}
      height={height}
      alt=""
      aria-hidden="true"
      draggable={false}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={cn(
        "pointer-events-none block object-contain object-bottom select-none dark:hue-rotate-180 dark:invert-[0.94]",
        className
      )}
    />
  );
}
