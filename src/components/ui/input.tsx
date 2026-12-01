import * as React from "react";

import { cn } from "@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Text input styled with Editorial Academic Clarity tokens and 1px hairline border.
 */
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "border-hairline bg-elevated text-text-primary placeholder:text-text-secondary focus-visible:border-brand focus-visible:ring-brand aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger flex h-10 w-full rounded-md border px-3 py-2 text-[15px] leading-6 transition-colors duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:ring-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
