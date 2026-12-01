import * as React from "react";

import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

/**
 * Multi-line textarea styled with Editorial Academic Clarity tokens and 1px hairline border.
 */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          "border-hairline bg-elevated text-text-primary placeholder:text-text-secondary focus-visible:border-brand focus-visible:ring-brand aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger flex min-h-[88px] w-full rounded-md border px-3 py-2 text-[15px] leading-6 transition-colors duration-150 focus-visible:ring-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
