import * as React from "react";

import { EditorialFigureImage } from "./EditorialFigureImage";

/**
 * Editorial-ink illustration of a uniformed Indonesian female student with backpack and smartphone.
 */
export function StudentBackpackFigure({ className }: { className?: string }) {
  return (
    <EditorialFigureImage
      src="/images/landing/student-female.webp"
      width={296}
      height={520}
      priority
      className={className}
    />
  );
}
