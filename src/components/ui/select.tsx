import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

const WIDTH_UTILITY_RE = /^(?:[a-z0-9-]+:)*(?:w|min-w|max-w)-.+$/i;

function splitSelectClasses(className?: string): {
  wrapperClasses: string;
  controlClasses: string;
} {
  if (!className) {
    return { wrapperClasses: "", controlClasses: "" };
  }
  const wrapper: string[] = [];
  const control: string[] = [];
  for (const token of className.trim().split(/\s+/)) {
    if (!token) continue;
    if (WIDTH_UTILITY_RE.test(token)) {
      wrapper.push(token);
    } else {
      control.push(token);
    }
  }
  return {
    wrapperClasses: wrapper.join(" "),
    controlClasses: control.join(" "),
  };
}

/**
 * Native accessible select control styled with Editorial Academic Clarity tokens.
 */
const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, ...props }, ref) => {
    const { wrapperClasses, controlClasses } = splitSelectClasses(className);
    return (
      <div className={cn("relative w-full", wrapperClasses)}>
        <select
          ref={ref}
          data-slot="select"
          className={cn(
            "border-hairline bg-elevated text-text-primary focus-visible:border-brand focus-visible:ring-brand aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger block h-10 w-full appearance-none rounded-md border bg-none py-2 pr-9 pl-3 text-[15px] leading-normal transition-colors duration-150 [-moz-appearance:none] [-webkit-appearance:none] focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            controlClasses
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          className="text-text-secondary pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2"
          aria-hidden="true"
        />
      </div>
    );
  }
);
Select.displayName = "Select";

export { Select };
