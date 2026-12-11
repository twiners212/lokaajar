import * as React from "react";

import { EditorialFigureImage } from "./EditorialFigureImage";

/**
 * Editorial-ink illustration of an Indonesian hijab-wearing teacher holding a clipboard and pen.
 */
export function TeacherHijabFigure({ className }: { className?: string }) {
  return (
    <EditorialFigureImage
      src="/images/landing/teacher-hijab.webp"
      width={267}
      height={520}
      priority
      className={className}
    />
  );
}
