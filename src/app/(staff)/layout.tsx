import * as React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { StaffShell } from "@/components/staff/staff-shell";
import type { StaffTenantContext } from "@/components/staff/providers";
import { getTenantProfile } from "@/modules/identity-tenant/service";
import { IdentityTenantError, requireStaffSession } from "@/modules/identity-tenant/session-guard";

export const dynamic = "force-dynamic";

/**
 * Server-side staff layout verifying Better Auth session & active tenant membership.
 * Redirects unauthenticated visitors to `/masuk`.
 */
export default async function StaffLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const incomingHeaders = await headers();
  const request = new Request("http://localhost/beranda", {
    headers: incomingHeaders,
  });

  let initialContext: StaffTenantContext;

  try {
    const staff = await requireStaffSession(request);
    const profile = await getTenantProfile(staff);

    initialContext = {
      tenant: profile.tenant,
      user: profile.user,
      academic_year: profile.academic_year,
      subscription: profile.subscription
        ? {
            ...profile.subscription,
            current_period_start:
              profile.subscription.current_period_start instanceof Date
                ? profile.subscription.current_period_start.toISOString()
                : String(profile.subscription.current_period_start),
            current_period_end:
              profile.subscription.current_period_end instanceof Date
                ? profile.subscription.current_period_end.toISOString()
                : String(profile.subscription.current_period_end),
          }
        : null,
    };
  } catch (error) {
    if (error instanceof IdentityTenantError) {
      if (error.code === "MEMBERSHIP_DEACTIVATED") {
        redirect("/masuk?error=membership_deactivated");
      }
      redirect("/masuk");
    }
    throw error;
  }

  return <StaffShell initialContext={initialContext}>{children}</StaffShell>;
}
