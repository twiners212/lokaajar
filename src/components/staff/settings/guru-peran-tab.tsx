"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Check, Copy, Info, Plus, UserCheck, UserX } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { STAFF_ROLES, type StaffRole } from "@/db/schema/types";
import { validatePasswordStrength } from "@/modules/identity-tenant/password-policy";
import { ApiClientError, fetchApiJson, ROLE_LABELS, type StaffTenantContext } from "../providers";
import { useStaffContext } from "../staff-shell";
import type { TenantSettingsResponse } from "./identitas-kop-tab";

export interface TenantMemberRow {
  id: string;
  user_id: string;
  name: string;
  email: string;
  roles: StaffRole[];
  nip_or_id: string | null;
  is_active: boolean;
  created_at: string;
}

interface MembersResponse {
  members: TenantMemberRow[];
}

const ROLE_BADGE_VARIANT: Record<StaffRole, "brand" | "success" | "outline"> = {
  SCHOOL_ADMIN: "brand",
  TEACHER: "success",
  PROCTOR: "outline",
};

const addMemberFormSchema = z
  .object({
    name: z.string().trim().min(2, "Nama staf minimal 2 karakter.").max(120),
    email: z.string().trim().email("Format email tidak valid.").max(255),
    password: z.string().max(128),
    nip_or_id: z.string().trim().max(64),
    roles: z.array(z.enum(STAFF_ROLES)).min(1, "Pilih minimal satu peran staf."),
  })
  .superRefine((values, ctx) => {
    if (values.password.length > 0) {
      const check = validatePasswordStrength(values.password, values.email);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["password"],
          message: check.message ?? "Kata sandi tidak memenuhi kebijakan keamanan.",
        });
      }
    }
  });

type AddMemberFormValues = z.infer<typeof addMemberFormSchema>;

const editMemberFormSchema = z.object({
  roles: z.array(z.enum(STAFF_ROLES)).min(1, "Minimal satu peran harus aktif."),
  nip_or_id: z.string().trim().max(64),
  is_active: z.boolean(),
});

type EditMemberFormValues = z.infer<typeof editMemberFormSchema>;

/**
 * Tab `Guru & Peran`: staff table with multi-role badges, join code bar,
 * invite/add modal (`POST /api/v1/tenant/members`), and role/active edit (`PATCH /api/v1/tenant/members/:id`).
 */
export function GuruPeranTab() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const context = useStaffContext();

  const [addOpen, setAddOpen] = React.useState(false);
  const [editingMember, setEditingMember] = React.useState<TenantMemberRow | null>(null);
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ["tenant-members"],
    queryFn: () => fetchApiJson<MembersResponse>("/api/v1/tenant/members"),
  });

  const settingsQuery = useQuery({
    queryKey: ["tenant-settings"],
    queryFn: () => fetchApiJson<TenantSettingsResponse>("/api/v1/tenant/settings"),
  });

  const members = membersQuery.data?.members ?? [];
  const activeCount = members.filter((m) => m.is_active).length;
  const maxTeachers = context.subscription?.max_teachers ?? 10;

  const toggleJoinCodeMutation = useMutation({
    mutationFn: async (nextEnabled: boolean) => {
      return fetchApiJson<TenantSettingsResponse>("/api/v1/tenant/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ join_code_enabled: nextEnabled }),
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      queryClient.setQueryData(["tenant-settings"], data);
      await queryClient.invalidateQueries({ queryKey: ["tenant-me"] });
      router.refresh();
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal memperbarui Kode Gabung Sekolah."
      );
    },
  });

  const addForm = useForm<AddMemberFormValues>({
    resolver: zodResolver(addMemberFormSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      nip_or_id: "",
      roles: ["TEACHER"],
    },
  });

  const createMemberMutation = useMutation({
    mutationFn: async (values: AddMemberFormValues) => {
      return fetchApiJson<{ member: TenantMemberRow }>("/api/v1/tenant/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name,
          email: values.email.toLowerCase(),
          ...(values.password.trim().length > 0 ? { password: values.password } : {}),
          roles: values.roles,
          nip_or_id: values.nip_or_id || null,
        }),
      });
    },
    onSuccess: async () => {
      setActionError(null);
      setAddOpen(false);
      addForm.reset({ name: "", email: "", password: "", nip_or_id: "", roles: ["TEACHER"] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-members"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-members-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
      router.refresh();
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal menambahkan akun guru/staf."
      );
    },
  });

  const editForm = useForm<EditMemberFormValues>({
    resolver: zodResolver(editMemberFormSchema),
    defaultValues: {
      roles: ["TEACHER"],
      nip_or_id: "",
      is_active: true,
    },
  });

  React.useEffect(() => {
    if (editingMember) {
      editForm.reset({
        roles: editingMember.roles,
        nip_or_id: editingMember.nip_or_id ?? "",
        is_active: editingMember.is_active,
      });
      setActionError(null);
    }
  }, [editingMember, editForm]);

  const updateMemberMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: EditMemberFormValues }) => {
      return fetchApiJson<{ member: TenantMemberRow }>(`/api/v1/tenant/members/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roles: payload.roles,
          nip_or_id: payload.nip_or_id || null,
          is_active: payload.is_active,
        }),
      });
    },
    onSuccess: async (data) => {
      setActionError(null);
      setEditingMember(null);
      if (data.member.user_id === context.user.id) {
        queryClient.setQueryData<StaffTenantContext>(["tenant-me"], (prev) => {
          const base = prev ?? context;
          return {
            ...base,
            user: {
              ...base.user,
              available_roles: data.member.roles,
            },
          };
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-members"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-members-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
      router.refresh();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : "Gagal memperbarui data staf.");
    },
  });

  const quickToggleActiveMutation = useMutation({
    mutationFn: async (member: TenantMemberRow) => {
      return fetchApiJson<{ member: TenantMemberRow }>(`/api/v1/tenant/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !member.is_active }),
      });
    },
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tenant-members"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-members-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["tenant-me"] }),
      ]);
      router.refresh();
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiClientError ? err.message : "Gagal mengubah status keanggotaan."
      );
    },
  });

  const joinCode = settingsQuery.data?.tenant.join_code ?? null;
  const joinCodeEnabled = settingsQuery.data?.tenant.join_code_enabled ?? false;

  const handleCopyJoinCode = async () => {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const toggleRoleInForm = (
    currentRoles: StaffRole[],
    role: StaffRole,
    setter: (next: StaffRole[]) => void
  ) => {
    if (currentRoles.includes(role)) {
      if (currentRoles.length === 1) return;
      setter(currentRoles.filter((r) => r !== role));
    } else {
      setter([...currentRoles, role]);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header Row */}
      <section className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Daftar Akun Guru &amp; Multi-Peran
          </h1>
          <Badge variant="outline" className="tabular-nums">
            {activeCount} dari {maxTeachers} kuota guru aktif
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="border-hairline bg-elevated inline-flex items-center gap-2 rounded-md border px-3 py-1.5">
            <span className="text-text-primary text-xs font-medium tabular-nums">
              Kode Gabung:{" "}
              <strong className="font-semibold">{joinCode ?? "Otomatis saat aktif"}</strong>
            </span>
            {joinCode && (
              <button
                type="button"
                onClick={() => void handleCopyJoinCode()}
                aria-label="Salin kode gabung sekolah"
                className="text-brand hover:bg-subtle rounded p-1 transition-colors"
              >
                {copiedCode ? (
                  <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              disabled={toggleJoinCodeMutation.isPending}
              onClick={() => toggleJoinCodeMutation.mutate(!joinCodeEnabled)}
              aria-pressed={joinCodeEnabled}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
                joinCodeEnabled ? "bg-success-bg text-success-fg" : "bg-subtle text-text-secondary"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  joinCodeEnabled ? "bg-success" : "bg-text-secondary"
                }`}
              />
              <span>{joinCodeEnabled ? "Aktif" : "Nonaktif"}</span>
            </button>
          </div>

          <Button
            type="button"
            onClick={() => {
              setActionError(null);
              setAddOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tambah Guru</span>
          </Button>
        </div>
      </section>

      {actionError && !addOpen && !editingMember && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {actionError}
        </div>
      )}

      {/* Staff Table */}
      {membersQuery.isLoading ? (
        <div className="text-text-secondary py-8 text-sm">Memuat daftar guru dan staf...</div>
      ) : membersQuery.isError ? (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {membersQuery.error instanceof ApiClientError
            ? membersQuery.error.message
            : "Gagal memuat daftar staf."}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama &amp; Email</TableHead>
              <TableHead>NIP / ID</TableHead>
              <TableHead>Peran Aktif</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-text-secondary py-8 text-center">
                  Belum ada akun staf terdaftar.
                </TableCell>
              </TableRow>
            ) : (
              members.map((member) => (
                <TableRow key={member.id}>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="text-text-primary font-semibold">{member.name}</span>
                      <span className="text-text-secondary text-xs">{member.email}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-text-secondary text-xs tabular-nums">
                    {member.nip_or_id ?? "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {member.roles.map((role) => (
                        <Badge key={role} variant={ROLE_BADGE_VARIANT[role]}>
                          {ROLE_LABELS[role]}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={member.is_active ? "success" : "danger"}>
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          member.is_active ? "bg-success" : "bg-danger"
                        }`}
                      />
                      <span>{member.is_active ? "Aktif" : "Nonaktif"}</span>
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setEditingMember(member)}
                      >
                        Atur Peran
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={quickToggleActiveMutation.isPending}
                        onClick={() => quickToggleActiveMutation.mutate(member)}
                      >
                        {member.is_active ? (
                          <>
                            <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Nonaktifkan</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Aktifkan</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      )}

      {/* Info Banner */}
      <aside className="border-hairline bg-info-bg text-info-fg flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
        <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Staf dengan peran ganda dapat langsung berpindah konteks Admin, Guru, dan Pengawas dari
          bilah atas tanpa memerlukan dua alamat email.
        </p>
      </aside>

      {/* Add Member Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Akun Guru / Staf</DialogTitle>
            <DialogDescription>
              Tambahkan anggota baru ke sekolah (maksimal {maxTeachers} staf aktif pada paket saat
              ini).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={addForm.handleSubmit((values) => {
              setActionError(null);
              createMemberMutation.mutate(values);
            })}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {actionError && addOpen && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
              >
                {actionError}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-member-name">Nama Lengkap</Label>
              <Input
                id="add-member-name"
                {...addForm.register("name")}
                placeholder="Siti Aminah, S.Pd."
                aria-invalid={Boolean(addForm.formState.errors.name)}
              />
              {addForm.formState.errors.name && (
                <p className="text-danger-fg text-xs">{addForm.formState.errors.name.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-member-email">Email</Label>
              <Input
                id="add-member-email"
                type="email"
                {...addForm.register("email")}
                placeholder="siti@sekolah.sch.id"
                aria-invalid={Boolean(addForm.formState.errors.email)}
              />
              {addForm.formState.errors.email && (
                <p className="text-danger-fg text-xs">{addForm.formState.errors.email.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-member-password">Kata Sandi Awal</Label>
                <Input
                  id="add-member-password"
                  type="password"
                  {...addForm.register("password")}
                  placeholder="Min. 8 karakter"
                  aria-invalid={Boolean(addForm.formState.errors.password)}
                />
                {addForm.formState.errors.password && (
                  <p className="text-danger-fg text-xs">
                    {addForm.formState.errors.password.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-member-nip">NIP / ID Staf (Opsional)</Label>
                <Input
                  id="add-member-nip"
                  {...addForm.register("nip_or_id")}
                  placeholder="19850101..."
                  className="tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label>Kombinasi Peran</Label>
              <div className="flex flex-wrap gap-2">
                {STAFF_ROLES.map((role) => {
                  const selected = addForm.watch("roles").includes(role);
                  return (
                    <label
                      key={role}
                      className={`border-hairline inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium ${
                        selected
                          ? "border-brand bg-brand-tint text-brand-on-tint"
                          : "bg-elevated text-text-secondary"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() =>
                          toggleRoleInForm(addForm.getValues("roles"), role, (next) =>
                            addForm.setValue("roles", next, { shouldValidate: true })
                          )
                        }
                        className="accent-brand h-3.5 w-3.5"
                      />
                      <span>{ROLE_LABELS[role]}</span>
                    </label>
                  );
                })}
              </div>
              {addForm.formState.errors.roles && (
                <p className="text-danger-fg text-xs">{addForm.formState.errors.roles.message}</p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={createMemberMutation.isPending}>
                {createMemberMutation.isPending ? "Menyimpan..." : "Simpan Staf"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Member Modal */}
      <Dialog
        open={Boolean(editingMember)}
        onOpenChange={(open) => !open && setEditingMember(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Atur Peran &amp; Status Staf</DialogTitle>
            <DialogDescription>
              {editingMember
                ? `${editingMember.name} (${editingMember.email})`
                : "Perbarui kombinasi peran dan status aktif."}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={editForm.handleSubmit((values) => {
              if (!editingMember) return;
              setActionError(null);
              updateMemberMutation.mutate({ id: editingMember.id, payload: values });
            })}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {actionError && editingMember && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
              >
                {actionError}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Label>Kombinasi Peran</Label>
              <div className="flex flex-wrap gap-2">
                {STAFF_ROLES.map((role) => {
                  const selected = editForm.watch("roles").includes(role);
                  return (
                    <label
                      key={role}
                      className={`border-hairline inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium ${
                        selected
                          ? "border-brand bg-brand-tint text-brand-on-tint"
                          : "bg-elevated text-text-secondary"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() =>
                          toggleRoleInForm(editForm.getValues("roles"), role, (next) =>
                            editForm.setValue("roles", next, { shouldValidate: true })
                          )
                        }
                        className="accent-brand h-3.5 w-3.5"
                      />
                      <span>{ROLE_LABELS[role]}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-member-nip">NIP / ID Staf</Label>
              <Input
                id="edit-member-nip"
                {...editForm.register("nip_or_id")}
                className="tabular-nums"
              />
            </div>

            <label className="border-hairline bg-subtle/50 flex cursor-pointer items-center justify-between rounded-md border p-3 text-sm">
              <span className="font-medium">Status Keanggotaan Aktif</span>
              <input
                type="checkbox"
                checked={editForm.watch("is_active")}
                onChange={(e) => editForm.setValue("is_active", e.target.checked)}
                className="accent-brand h-4 w-4"
              />
            </label>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setEditingMember(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={updateMemberMutation.isPending}>
                {updateMemberMutation.isPending ? "Menyimpan..." : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
