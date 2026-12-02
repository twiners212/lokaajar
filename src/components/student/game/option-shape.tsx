import * as React from "react";

export function OptionShapeSvg({
  shape,
}: {
  shape: "triangle" | "circle" | "square" | "diamond" | "star";
}) {
  switch (shape) {
    case "triangle":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,2 14,13 2,13" />
        </svg>
      );
    case "circle":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
        </svg>
      );
    case "square":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" rx="1" />
        </svg>
      );
    case "diamond":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,1 15,8 8,15 1,8" />
        </svg>
      );
    case "star":
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <polygon points="8,1 10,6 15,6 11,9 12.5,14.5 8,11 3.5,14.5 5,9 1,6 6,6" />
        </svg>
      );
  }
}

export function BoltIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}
