"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  BillingCycle,
  InstitutionType,
  PlanCode,
  StaffRole,
  SubscriptionStatus,
  TenantLevelOption,
  TenantStatus,
} from "@/db/schema/types";

export interface StaffTenantContext {
  tenant: {
    id: string;
    name: string;
    institution_type: InstitutionType;
    levels: TenantLevelOption[];
    npsn: string | null;
    address: string | null;
    principal_name: string | null;
    principal_nip: string | null;
    join_code_enabled: boolean;
    status: TenantStatus;
  };
  user: {
    id: string;
    email: string;
    name: string;
    active_role: StaffRole;
    available_roles: StaffRole[];
  };
  academic_year: {
    id: string;
    label: string;
    active_semester: 1 | 2;
    is_current: boolean;
  } | null;
  subscription: {
    id: string;
    billing_cycle: BillingCycle;
    status: SubscriptionStatus;
    ai_units_balance: number;
    auto_renew: boolean;
    current_period_start: string;
    current_period_end: string;
    plan_code: PlanCode;
    plan_name: string;
    max_teachers: number;
    monthly_ai_units: number;
    max_concurrent_exam: number;
  } | null;
}

export const ROLE_LABELS: Record<StaffRole, string> = {
  SCHOOL_ADMIN: "Admin Sekolah",
  TEACHER: "Guru",
  PROCTOR: "Pengawas",
};

export const ROLE_FULL_LABELS: Record<StaffRole, string> = {
  SCHOOL_ADMIN: "Admin Sekolah",
  TEACHER: "Guru Mata Pelajaran",
  PROCTOR: "Pengawas Ujian",
};

export interface ApiErrorDetailItem {
  field?: string;
  issue: string;
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: ApiErrorDetailItem[];

  constructor(code: string, message: string, status: number, details?: ApiErrorDetailItem[]) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface ApiResponseEnvelope<T> {
  ok: boolean;
  request_id?: string;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: ApiErrorDetailItem[];
  };
}

/**
 * Fetches JSON from LokaAjar `/api/v1/*` endpoints and unwraps the standard API envelope.
 */
export async function fetchApiJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    credentials: "include",
    ...init,
  });

  let parsed: ApiResponseEnvelope<T> | null = null;
  try {
    parsed = (await response.json()) as ApiResponseEnvelope<T>;
  } catch {
    if (!response.ok) {
      throw new ApiClientError(
        "INTERNAL_ERROR",
        "Gagal memproses respons server.",
        response.status
      );
    }
    throw new ApiClientError("INTERNAL_ERROR", "Format respons server tidak valid.", 500);
  }

  if (!response.ok || !parsed?.ok || parsed.data === undefined) {
    throw new ApiClientError(
      parsed?.error?.code ?? "INTERNAL_ERROR",
      parsed?.error?.message ?? "Terjadi kesalahan saat menghubungi server.",
      response.status,
      parsed?.error?.details
    );
  }

  return parsed.data;
}

/**
 * Provides a stable TanStack QueryClient instance across staff workspace routes.
 */
export function StaffProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
