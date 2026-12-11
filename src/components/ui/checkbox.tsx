import * as React from "react";
import { Check, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  indeterminate?: boolean;
}

/**
 * Accessible checkbox control styled with Editorial Academic Clarity tokens and WCAG 2.1 AA focus ring.
 */
const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, checked, indeterminate = false, disabled, ...props }, ref) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);

    React.useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    React.useEffect(() => {
      if (innerRef.current) {
        innerRef.current.indeterminate = indeterminate;
      }
    }, [indeterminate]);

    const isChecked = Boolean(checked);

    return (
      <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center align-middle">
        <input
          ref={innerRef}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          className={cn(
            "peer bg-elevated checked:border-brand checked:bg-brand focus-visible:ring-ring h-4 w-4 cursor-pointer appearance-none rounded-[4px] border border-[#94A3B8] transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#64748B]",
            indeterminate && "border-brand bg-brand",
            className
          )}
          {...props}
        />
        {(isChecked || indeterminate) && (
          <span
            aria-hidden="true"
            className="text-primary-foreground pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {indeterminate ? (
              <Minus className="h-3 w-3 stroke-[3]" />
            ) : (
              <Check className="h-3 w-3 stroke-[3]" />
            )}
          </span>
        )}
      </span>
    );
  }
);
Checkbox.displayName = "Checkbox";

export { Checkbox };
