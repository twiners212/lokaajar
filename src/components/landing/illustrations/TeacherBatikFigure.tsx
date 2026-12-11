import * as React from "react";

import { EditorialFigureImage } from "./EditorialFigureImage";

/**
 * Editorial-ink illustration of an Indonesian male teacher in a batik shirt holding a textbook.
 */
export function TeacherBatikFigure({ className }: { className?: string }) {
  return (
    <EditorialFigureImage
      src="/images/landing/teacher-batik.webp"
      width={253}
      height={520}
      priority
      className={className}
    />
  );
}
