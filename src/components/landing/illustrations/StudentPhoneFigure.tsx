import * as React from "react";

import { EditorialFigureImage } from "./EditorialFigureImage";

/**
 * Editorial-ink illustration of a uniformed Indonesian male student holding a smartphone.
 */
export function StudentPhoneFigure({ className }: { className?: string }) {
  return (
    <EditorialFigureImage
      src="/images/landing/student-male.webp"
      width={261}
      height={520}
      priority
      className={className}
    />
  );
}
