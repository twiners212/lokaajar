"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  BookMarked,
  FileSpreadsheet,
  GraduationCap,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CURRICULUM_PHASES, type CurriculumPhase, type StudentGender } from "@/db/schema/types";
import { ApiClientError, fetchApiJson } from "../providers";
import { StudentImportWizard } from "./student-import-wizard";

interface ClassroomItem {
  id: string;
  academic_year_id: string;
  academic_year_label: string;
  name: string;
  grade_level: string;
  phase: CurriculumPhase;
}

interface SubjectItem {
  id: string;
  code: string;
  name: string;
  default_kktp: string;
}

interface StudentItem {
  id: string;
  classroom_id: string;
  classroom_name: string;
  grade_level: string;
  phase: CurriculumPhase;
  full_name: string;
  student_number: string | null;
  gender: StudentGender | null;
  is_active: boolean;
}

const classroomFormSchema = z.object({
  name: z.string().trim().min(1, "Nama kelas wajib diisi.").max(64),
  grade_level: z.string().trim().min(1, "Tingkat kelas wajib diisi.").max(32),
  phase: z.enum(CURRICULUM_PHASES),
});
type ClassroomFormValues = z.infer<typeof classroomFormSchema>;

const subjectFormSchema = z.object({
  code: z.string().trim().min(1, "Kode mapel wajib diisi.").max(32),
  name: z.string().trim().min(2, "Nama mapel minimal 2 karakter.").max(120),
  default_kktp: z.coerce
    .number({ invalid_type_error: "KKTP harus berupa angka." })
    .min(0, "KKTP minimal 0.")
    .max(100, "KKTP maksimal 100."),
});
type SubjectFormValues = z.infer<typeof subjectFormSchema>;

const studentFormSchema = z.object({
  classroom_id: z.string().uuid("Pilih kelas tujuan."),
  full_name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter.").max(160),
  student_number: z.string().trim().max(64),
  gender: z.enum(["", "L", "P"]),
  is_active: z.boolean(),
});
type StudentFormValues = z.infer<typeof studentFormSchema>;

/**
 * Tab `Kelas & Siswa`: classrooms & subjects CRUD, students table with filters,
 * and 3-step `.xlsx` student import wizard.
 */
export function KelasSiswaTab() {
  const queryClient = useQueryClient();

  const [subSection, setSubSection] = React.useState<"siswa" | "impor" | "kelas" | "mapel">(
    "siswa"
  );
  const [studentClassroomFilter, setStudentClassroomFilter] = React.useState<string>("");
  const [studentSearch, setStudentSearch] = React.useState<string>("");
  const [debouncedStudentSearch, setDebouncedStudentSearch] = React.useState<string>("");
  const [sectionError, setSectionError] = React.useState<string | null>(null);

  const [classroomDialog, setClassroomDialog] = React.useState<
    { mode: "create" } | { mode: "edit"; item: ClassroomItem } | null
  >(null);
  const [subjectDialog, setSubjectDialog] = React.useState<
    { mode: "create" } | { mode: "edit"; item: SubjectItem } | null
  >(null);
  const [studentDialog, setStudentDialog] = React.useState<
    { mode: "create" } | { mode: "edit"; item: StudentItem } | null
  >(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedStudentSearch(studentSearch.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [studentSearch]);

  const classroomsQuery = useQuery({
    queryKey: ["classrooms"],
    queryFn: () => fetchApiJson<{ classrooms: ClassroomItem[] }>("/api/v1/classrooms"),
  });

  const subjectsQuery = useQuery({
    queryKey: ["subjects"],
    queryFn: () => fetchApiJson<{ subjects: SubjectItem[] }>("/api/v1/subjects"),
  });

  const studentQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (studentClassroomFilter) params.set("classroom_id", studentClassroomFilter);
    if (debouncedStudentSearch) params.set("search", debouncedStudentSearch);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [studentClassroomFilter, debouncedStudentSearch]);

  const studentsQuery = useQuery({
    queryKey: ["students", studentClassroomFilter, debouncedStudentSearch],
    queryFn: () =>
      fetchApiJson<{ students: StudentItem[] }>(`/api/v1/students${studentQueryString}`),
  });

  const classrooms = React.useMemo(
    () => classroomsQuery.data?.classrooms ?? [],
    [classroomsQuery.data?.classrooms]
  );
  const subjects = subjectsQuery.data?.subjects ?? [];
  const students = studentsQuery.data?.students ?? [];

  // Forms
  const classroomForm = useForm<ClassroomFormValues>({
    resolver: zodResolver(classroomFormSchema),
    defaultValues: { name: "", grade_level: "7", phase: "D" },
  });

  const subjectForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { code: "", name: "", default_kktp: 75 },
  });

  const studentForm = useForm<StudentFormValues>({
    resolver: zodResolver(studentFormSchema),
    defaultValues: {
      classroom_id: "",
      full_name: "",
      student_number: "",
      gender: "",
      is_active: true,
    },
  });

  React.useEffect(() => {
    if (!classroomDialog) return;
    setSectionError(null);
    if (classroomDialog.mode === "edit") {
      classroomForm.reset({
        name: classroomDialog.item.name,
        grade_level: classroomDialog.item.grade_level,
        phase: classroomDialog.item.phase,
      });
    } else {
      classroomForm.reset({ name: "", grade_level: "7", phase: "D" });
    }
  }, [classroomDialog, classroomForm]);

  React.useEffect(() => {
    if (!subjectDialog) return;
    setSectionError(null);
    if (subjectDialog.mode === "edit") {
      subjectForm.reset({
        code: subjectDialog.item.code,
        name: subjectDialog.item.name,
        default_kktp: Number(subjectDialog.item.default_kktp) || 75,
      });
    } else {
      subjectForm.reset({ code: "", name: "", default_kktp: 75 });
    }
  }, [subjectDialog, subjectForm]);

  React.useEffect(() => {
    if (!studentDialog) return;
    setSectionError(null);
    if (studentDialog.mode === "edit") {
      studentForm.reset({
        classroom_id: studentDialog.item.classroom_id,
        full_name: studentDialog.item.full_name,
        student_number: studentDialog.item.student_number ?? "",
        gender: studentDialog.item.gender ?? "",
        is_active: studentDialog.item.is_active,
      });
    } else {
      studentForm.reset({
        classroom_id: classrooms[0]?.id ?? "",
        full_name: "",
        student_number: "",
        gender: "",
        is_active: true,
      });
    }
  }, [studentDialog, studentForm, classrooms]);

  // Mutations: Classrooms
  const saveClassroomMutation = useMutation({
    mutationFn: async (values: ClassroomFormValues) => {
      if (classroomDialog?.mode === "edit") {
        return fetchApiJson(`/api/v1/classrooms/${classroomDialog.item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        });
      }
      return fetchApiJson("/api/v1/classrooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
    },
    onSuccess: async () => {
      setClassroomDialog(null);
      await queryClient.invalidateQueries({ queryKey: ["classrooms"] });
      await queryClient.invalidateQueries({ queryKey: ["classrooms-summary"] });
    },
    onError: (err) => {
      setSectionError(err instanceof ApiClientError ? err.message : "Gagal menyimpan kelas.");
    },
  });

  const deleteClassroomMutation = useMutation({
    mutationFn: (id: string) => fetchApiJson(`/api/v1/classrooms/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSectionError(null);
      await queryClient.invalidateQueries({ queryKey: ["classrooms"] });
      await queryClient.invalidateQueries({ queryKey: ["classrooms-summary"] });
      await queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (err) => {
      setSectionError(err instanceof ApiClientError ? err.message : "Gagal menghapus kelas.");
    },
  });

  // Mutations: Subjects
  const saveSubjectMutation = useMutation({
    mutationFn: async (values: SubjectFormValues) => {
      const payload = {
        code: values.code.toUpperCase(),
        name: values.name,
        default_kktp: values.default_kktp,
      };
      if (subjectDialog?.mode === "edit") {
        return fetchApiJson(`/api/v1/subjects/${subjectDialog.item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      return fetchApiJson("/api/v1/subjects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      setSubjectDialog(null);
      await queryClient.invalidateQueries({ queryKey: ["subjects"] });
      await queryClient.invalidateQueries({ queryKey: ["subjects-summary"] });
    },
    onError: (err) => {
      setSectionError(
        err instanceof ApiClientError ? err.message : "Gagal menyimpan mata pelajaran."
      );
    },
  });

  const deleteSubjectMutation = useMutation({
    mutationFn: (id: string) => fetchApiJson(`/api/v1/subjects/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSectionError(null);
      await queryClient.invalidateQueries({ queryKey: ["subjects"] });
      await queryClient.invalidateQueries({ queryKey: ["subjects-summary"] });
    },
    onError: (err) => {
      setSectionError(
        err instanceof ApiClientError ? err.message : "Gagal menghapus mata pelajaran."
      );
    },
  });

  // Mutations: Students
  const saveStudentMutation = useMutation({
    mutationFn: async (values: StudentFormValues) => {
      const payload = {
        classroom_id: values.classroom_id,
        full_name: values.full_name,
        student_number: values.student_number || null,
        gender: values.gender === "L" || values.gender === "P" ? values.gender : null,
        is_active: values.is_active,
      };
      if (studentDialog?.mode === "edit") {
        return fetchApiJson(`/api/v1/students/${studentDialog.item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      return fetchApiJson("/api/v1/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      setStudentDialog(null);
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      await queryClient.invalidateQueries({ queryKey: ["students-summary"] });
    },
    onError: (err) => {
      setSectionError(err instanceof ApiClientError ? err.message : "Gagal menyimpan data siswa.");
    },
  });

  const deleteStudentMutation = useMutation({
    mutationFn: (id: string) => fetchApiJson(`/api/v1/students/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSectionError(null);
      await queryClient.invalidateQueries({ queryKey: ["students"] });
      await queryClient.invalidateQueries({ queryKey: ["students-summary"] });
    },
    onError: (err) => {
      setSectionError(err instanceof ApiClientError ? err.message : "Gagal menghapus siswa.");
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
            Manajemen Kelas, Mata Pelajaran &amp; Siswa
          </h1>
          <p className="text-text-secondary mt-1 text-sm leading-6">
            Atur rombongan belajar, mata pelajaran &amp; KKTP, daftar peserta didik, serta impor
            massal dari berkas Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="tabular-nums">
            {classrooms.length} Kelas
          </Badge>
          <Badge variant="outline" className="tabular-nums">
            {subjects.length} Mapel
          </Badge>
          <Badge variant="outline" className="tabular-nums">
            {students.length} Siswa
          </Badge>
        </div>
      </header>

      {sectionError && !classroomDialog && !subjectDialog && !studentDialog && (
        <div
          role="alert"
          className="border-hairline bg-danger-bg text-danger-fg rounded-lg border px-4 py-3 text-sm"
        >
          {sectionError}
        </div>
      )}

      <Tabs
        value={subSection}
        onValueChange={(val) => setSubSection(val as "siswa" | "impor" | "kelas" | "mapel")}
      >
        <TabsList className="rounded-t-lg border border-b-0">
          <TabsTrigger value="siswa">
            <Users className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Daftar Siswa</span>
          </TabsTrigger>
          <TabsTrigger value="impor">
            <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Impor Excel (.xlsx)</span>
          </TabsTrigger>
          <TabsTrigger value="kelas">
            <GraduationCap className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Kelas / Rombel</span>
          </TabsTrigger>
          <TabsTrigger value="mapel">
            <BookMarked className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Mata Pelajaran</span>
          </TabsTrigger>
        </TabsList>

        {/* Sub-tab 1: Students */}
        <TabsContent value="siswa" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardContent className="flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-end">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="filter-student-classroom">Filter Kelas</Label>
                  <Select
                    id="filter-student-classroom"
                    value={studentClassroomFilter}
                    onChange={(e) => setStudentClassroomFilter(e.target.value)}
                  >
                    <option value="">Semua Kelas</option>
                    {classrooms.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} (Fase {cls.phase})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="filter-student-search">Cari Nama / NIS</Label>
                  <div className="relative">
                    <Search
                      className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <Input
                      id="filter-student-search"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Cari nama atau NIS..."
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => setSubSection("impor")}>
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  <span>Impor .xlsx</span>
                </Button>
                <Button
                  type="button"
                  disabled={classrooms.length === 0}
                  onClick={() => setStudentDialog({ mode: "create" })}
                  title={
                    classrooms.length === 0 ? "Buat minimal satu kelas terlebih dahulu" : undefined
                  }
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Tambah Siswa</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama Lengkap</TableHead>
                <TableHead>NIS</TableHead>
                <TableHead>Kelas</TableHead>
                <TableHead>L/P</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {studentsQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-text-secondary py-8 text-center">
                    Memuat daftar siswa...
                  </TableCell>
                </TableRow>
              ) : students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-text-secondary py-8 text-center">
                    Belum ada data siswa. Gunakan tombol &ldquo;Tambah Siswa&rdquo; atau
                    &ldquo;Impor .xlsx&rdquo;.
                  </TableCell>
                </TableRow>
              ) : (
                students.map((student) => (
                  <TableRow key={student.id}>
                    <TableCell className="font-semibold">{student.full_name}</TableCell>
                    <TableCell className="text-text-secondary tabular-nums">
                      {student.student_number ?? "—"}
                    </TableCell>
                    <TableCell>{student.classroom_name}</TableCell>
                    <TableCell>{student.gender ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant={student.is_active ? "success" : "outline"}>
                        {student.is_active ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setStudentDialog({ mode: "edit", item: student })}
                          aria-label={`Ubah ${student.full_name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={deleteStudentMutation.isPending}
                          onClick={() => deleteStudentMutation.mutate(student.id)}
                          aria-label={`Hapus ${student.full_name}`}
                        >
                          <Trash2 className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TabsContent>

        {/* Sub-tab 2: 3-Step Excel Import Wizard */}
        <TabsContent value="impor" className="mt-4">
          <StudentImportWizard onCompleted={() => setSubSection("siswa")} />
        </TabsContent>

        {/* Sub-tab 3: Classrooms */}
        <TabsContent value="kelas" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Daftar Rombongan Belajar (Kelas)
              </CardTitle>
              <Button type="button" onClick={() => setClassroomDialog({ mode: "create" })}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Kelas</span>
              </Button>
            </CardHeader>
          </Card>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama Kelas</TableHead>
                <TableHead>Tingkat</TableHead>
                <TableHead>Fase</TableHead>
                <TableHead>Tahun Ajaran</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {classroomsQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-text-secondary py-8 text-center">
                    Memuat daftar kelas...
                  </TableCell>
                </TableRow>
              ) : classrooms.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-text-secondary py-8 text-center">
                    Belum ada kelas terdaftar.
                  </TableCell>
                </TableRow>
              ) : (
                classrooms.map((cls) => (
                  <TableRow key={cls.id}>
                    <TableCell className="font-semibold">{cls.name}</TableCell>
                    <TableCell className="tabular-nums">Kelas {cls.grade_level}</TableCell>
                    <TableCell>
                      <Badge variant="info">Fase {cls.phase}</Badge>
                    </TableCell>
                    <TableCell className="text-text-secondary tabular-nums">
                      {cls.academic_year_label}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setClassroomDialog({ mode: "edit", item: cls })}
                          aria-label={`Ubah kelas ${cls.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={deleteClassroomMutation.isPending}
                          onClick={() => deleteClassroomMutation.mutate(cls.id)}
                          aria-label={`Hapus kelas ${cls.name}`}
                        >
                          <Trash2 className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TabsContent>

        {/* Sub-tab 4: Subjects */}
        <TabsContent value="mapel" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-5 py-4">
              <CardTitle className="text-base font-semibold">
                Daftar Mata Pelajaran &amp; KKTP Default
              </CardTitle>
              <Button type="button" onClick={() => setSubjectDialog({ mode: "create" })}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Mapel</span>
              </Button>
            </CardHeader>
          </Card>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kode</TableHead>
                <TableHead>Nama Mata Pelajaran</TableHead>
                <TableHead>KKTP Default</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subjectsQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-text-secondary py-8 text-center">
                    Memuat mata pelajaran...
                  </TableCell>
                </TableRow>
              ) : subjects.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-text-secondary py-8 text-center">
                    Belum ada mata pelajaran terdaftar.
                  </TableCell>
                </TableRow>
              ) : (
                subjects.map((sub) => (
                  <TableRow key={sub.id}>
                    <TableCell>
                      <Badge variant="outline" className="tabular-nums">
                        {sub.code}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold">{sub.name}</TableCell>
                    <TableCell className="tabular-nums">{sub.default_kktp}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSubjectDialog({ mode: "edit", item: sub })}
                          aria-label={`Ubah mapel ${sub.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={deleteSubjectMutation.isPending}
                          onClick={() => deleteSubjectMutation.mutate(sub.id)}
                          aria-label={`Hapus mapel ${sub.name}`}
                        >
                          <Trash2 className="text-danger h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TabsContent>
      </Tabs>

      {/* Classroom Modal */}
      <Dialog
        open={Boolean(classroomDialog)}
        onOpenChange={(open) => !open && setClassroomDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {classroomDialog?.mode === "edit" ? "Ubah Data Kelas" : "Tambah Kelas Baru"}
            </DialogTitle>
            <DialogDescription>
              Tentukan nama rombongan belajar, tingkat, dan fase Kurikulum Permendikdasmen 13/2025.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={classroomForm.handleSubmit((values) => saveClassroomMutation.mutate(values))}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {sectionError && classroomDialog && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
              >
                {sectionError}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cls-name">Nama Kelas</Label>
              <Input
                id="cls-name"
                {...classroomForm.register("name")}
                placeholder="Mis. VII-A atau X IPA 1"
              />
              {classroomForm.formState.errors.name && (
                <p className="text-danger-fg text-xs">
                  {classroomForm.formState.errors.name.message}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cls-grade">Tingkat Kelas</Label>
                <Input
                  id="cls-grade"
                  {...classroomForm.register("grade_level")}
                  placeholder="7"
                  className="tabular-nums"
                />
                {classroomForm.formState.errors.grade_level && (
                  <p className="text-danger-fg text-xs">
                    {classroomForm.formState.errors.grade_level.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cls-phase">Fase</Label>
                <Select id="cls-phase" {...classroomForm.register("phase")}>
                  {CURRICULUM_PHASES.map((phase) => (
                    <option key={phase} value={phase}>
                      Fase {phase}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setClassroomDialog(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={saveClassroomMutation.isPending}>
                {saveClassroomMutation.isPending ? "Menyimpan..." : "Simpan Kelas"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Subject Modal */}
      <Dialog
        open={Boolean(subjectDialog)}
        onOpenChange={(open) => !open && setSubjectDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {subjectDialog?.mode === "edit"
                ? "Ubah Mata Pelajaran"
                : "Tambah Mata Pelajaran Baru"}
            </DialogTitle>
            <DialogDescription>
              Atur kode singkat, nama mata pelajaran, dan ambang ketuntasan KKTP (0–100).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={subjectForm.handleSubmit((values) => saveSubjectMutation.mutate(values))}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {sectionError && subjectDialog && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
              >
                {sectionError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-code">Kode Mapel</Label>
                <Input
                  id="sub-code"
                  {...subjectForm.register("code")}
                  placeholder="IPA"
                  className="uppercase"
                />
                {subjectForm.formState.errors.code && (
                  <p className="text-danger-fg text-xs">
                    {subjectForm.formState.errors.code.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sub-kktp">KKTP Default</Label>
                <Input
                  id="sub-kktp"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  {...subjectForm.register("default_kktp")}
                  className="tabular-nums"
                />
                {subjectForm.formState.errors.default_kktp && (
                  <p className="text-danger-fg text-xs">
                    {subjectForm.formState.errors.default_kktp.message}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sub-name">Nama Mata Pelajaran</Label>
              <Input
                id="sub-name"
                {...subjectForm.register("name")}
                placeholder="Ilmu Pengetahuan Alam"
              />
              {subjectForm.formState.errors.name && (
                <p className="text-danger-fg text-xs">
                  {subjectForm.formState.errors.name.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setSubjectDialog(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={saveSubjectMutation.isPending}>
                {saveSubjectMutation.isPending ? "Menyimpan..." : "Simpan Mapel"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Student Modal */}
      <Dialog
        open={Boolean(studentDialog)}
        onOpenChange={(open) => !open && setStudentDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {studentDialog?.mode === "edit" ? "Ubah Data Siswa" : "Tambah Siswa Baru"}
            </DialogTitle>
            <DialogDescription>
              Siswa tidak dibuatkan akun permanen; daftar ini dipakai untuk ujian, presensi, dan
              buku nilai.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={studentForm.handleSubmit((values) => saveStudentMutation.mutate(values))}
            className="mt-4 flex flex-col gap-4"
            noValidate
          >
            {sectionError && studentDialog && (
              <div
                role="alert"
                className="border-hairline bg-danger-bg text-danger-fg rounded-md border px-3 py-2 text-xs"
              >
                {sectionError}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stu-classroom">Kelas</Label>
              <Select id="stu-classroom" {...studentForm.register("classroom_id")}>
                <option value="">Pilih kelas...</option>
                {classrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} (Fase {cls.phase})
                  </option>
                ))}
              </Select>
              {studentForm.formState.errors.classroom_id && (
                <p className="text-danger-fg text-xs">
                  {studentForm.formState.errors.classroom_id.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stu-name">Nama Lengkap Siswa</Label>
              <Input
                id="stu-name"
                {...studentForm.register("full_name")}
                placeholder="Aisyah Nur Hidayah"
              />
              {studentForm.formState.errors.full_name && (
                <p className="text-danger-fg text-xs">
                  {studentForm.formState.errors.full_name.message}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="stu-nis">Nomor Induk / NIS (Opsional)</Label>
                <Input
                  id="stu-nis"
                  {...studentForm.register("student_number")}
                  placeholder="20260001"
                  className="tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="stu-gender">Jenis Kelamin</Label>
                <Select id="stu-gender" {...studentForm.register("gender")}>
                  <option value="">Tidak ditentukan</option>
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </Select>
              </div>
            </div>

            <label className="border-hairline bg-subtle/50 flex cursor-pointer items-center justify-between rounded-md border p-3 text-sm">
              <span className="font-medium">Status Siswa Aktif</span>
              <input
                type="checkbox"
                checked={studentForm.watch("is_active")}
                onChange={(e) => studentForm.setValue("is_active", e.target.checked)}
                className="accent-brand h-4 w-4"
              />
            </label>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setStudentDialog(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={saveStudentMutation.isPending}>
                {saveStudentMutation.isPending ? "Menyimpan..." : "Simpan Siswa"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
