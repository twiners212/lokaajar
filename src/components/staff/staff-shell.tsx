"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import type { StaffRole } from "@/db/schema/types";
import { cn } from "@/lib/utils";
import { CommandPalette } from "./command-palette";
import { ContextualSubTabs } from "./contextual-sub-tabs";
import { fetchApiJson, StaffProviders, type StaffTenantContext } from "./providers";
import { TopWorkspaceNav } from "./top-workspace-nav";

export interface StaffShellProps {
  initialContext: StaffTenantContext;
  children: React.ReactNode;
}

const StaffShellContext = React.createContext<StaffTenantContext | null>(null);

/**
 * Returns the live tenant, user, academic year, and subscription context for staff routes.
 */
export function useStaffContext(): StaffTenantContext {
  const ctx = React.useContext(StaffShellContext);
  if (!ctx) {
    throw new Error("useStaffContext must be used inside <StaffShell>.");
  }
  return ctx;
}

function StaffShellInner({ initialContext, children }: StaffShellProps) {
  const pathname = usePathname();
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [optimisticRole, setOptimisticRole] = React.useState<StaffRole | null>(null);

  const isFullscreenProctor = pathname.startsWith("/ujian/") && pathname.endsWith("/pantau");

  const { data: liveContext } = useQuery({
    queryKey: ["tenant-me"],
    queryFn: () => fetchApiJson<StaffTenantContext>("/api/v1/tenant/me"),
    initialData: initialContext,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    setOptimisticRole(null);
  }, [initialContext.user.active_role, liveContext?.user.active_role]);

  const activeContext = React.useMemo<StaffTenantContext>(() => {
    const base = liveContext ?? initialContext;
    if (!optimisticRole) return base;
    return {
      ...base,
      user: {
        ...base.user,
        active_role: optimisticRole,
      },
    };
  }, [liveContext, initialContext, optimisticRole]);

  return (
    <StaffShellContext.Provider value={activeContext}>
      <div className="bg-canvas text-text-primary flex min-h-screen flex-col">
        {!isFullscreenProctor && (
          <React.Suspense
            fallback={
              <div className="border-hairline bg-elevated h-14 border-b" aria-hidden="true" />
            }
          >
            <TopWorkspaceNav
              context={activeContext}
              onOpenCommandPalette={() => setCommandOpen(true)}
              onRoleSwitched={(nextRole) => setOptimisticRole(nextRole)}
            />
            <ContextualSubTabs activeRole={activeContext.user.active_role} />
          </React.Suspense>
        )}

        <main
          className={cn(
            "flex w-full flex-1 flex-col gap-6",
            isFullscreenProctor ? "px-0 py-0" : "mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8"
          )}
        >
          {children}
        </main>

        <CommandPalette
          open={commandOpen}
          onOpenChange={setCommandOpen}
          activeRole={activeContext.user.active_role}
        />
      </div>
    </StaffShellContext.Provider>
  );
}

/**
 * Authenticated staff workspace shell wrapping TopWorkspaceNav, ContextualSubTabs,
 * TanStack Query provider, and Ctrl+K CommandPalette.
 */
export function StaffShell({ initialContext, children }: StaffShellProps) {
  return (
    <StaffProviders>
      <StaffShellInner initialContext={initialContext}>{children}</StaffShellInner>
    </StaffProviders>
  );
}
