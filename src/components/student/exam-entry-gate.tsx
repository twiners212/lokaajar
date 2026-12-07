"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BellOffIcon,
  CloudDoneIcon,
  LokaAjarMark,
  ShieldCheckIcon,
  WarningTriangleIcon,
} from "@/components/student/icons";
import {
  hydrateActiveExamState,
  saveJoinedExamPayload,
  type StoredExamAttempt,
} from "@/lib/student-exam-db";
import type { StudentExamPayloadDto } from "@/modules/exam-engine/serializer";

interface LookupExamSessionDto {
  id: string;
  title: string;
  room_label: string | null;
  classroom_name: string;
  subject_name: string;
  duration_minutes: number;
  grace_window_sec: number;
  strict_mode: boolean;
  max_strikes: number;
  requires_active_token: boolean;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
}

interface LookupStudentDto {
  id: string;
  full_name: string;
}

interface LookupResponseData {
  exam_session: LookupExamSessionDto;
  students: LookupStudentDto[];
}

interface ApiResponseEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

type EntryStep = "lookup" | "pick-student" | "prep";

export function ExamEntryGate() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCode = (searchParams.get("code") ?? "").trim().toUpperCase();

  const [step, setStep] = React.useState<EntryStep>("lookup");
  const [sessionCode, setSessionCode] = React.useState(initialCode);
  const [pin, setPin] = React.useState("");
  const [activeToken, setActiveToken] = React.useState("");
  const [lookupData, setLookupData] = React.useState<LookupResponseData | null>(null);
  const [studentSearch, setStudentSearch] = React.useState("");
  const [selectedStudent, setSelectedStudent] = React.useState<LookupStudentDto | null>(null);
  const [prepConfirmed, setPrepConfirmed] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [existingAttempt, setExistingAttempt] = React.useState<StoredExamAttempt | null>(null);

  React.useEffect(() => {
    if (initialCode && !sessionCode) {
      setSessionCode(initialCode);
    }
  }, [initialCode, sessionCode]);

  React.useEffect(() => {
    let mounted = true;
    hydrateActiveExamState()
      .then((hydrated) => {
        if (
          mounted &&
          hydrated.attempt &&
          (hydrated.attempt.status === "IN_PROGRESS" || hydrated.attempt.status === "LOCKED")
        ) {
          setExistingAttempt(hydrated.attempt);
        }
      })
      .catch(() => {
        // Non-blocking check for resume banner
      });
    return () => {
      mounted = false;
    };
  }, []);

  const filteredStudents = React.useMemo(() => {
    if (!lookupData) {
      return [];
    }
    const query = studentSearch.trim().toLowerCase();
    if (!query) {
      return lookupData.students;
    }
    return lookupData.students.filter((s) => s.full_name.toLowerCase().includes(query));
  }, [lookupData, studentSearch]);

  async function handleLookupSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setErrorCode(null);

    const normalizedCode = sessionCode.trim().toUpperCase();
    const trimmedPin = pin.trim();
    const normalizedToken = activeToken.trim().toUpperCase();

    if (normalizedCode.length < 4) {
      setErrorMsg("Masukkan kode sesi ujian yang valid (minimal 4 karakter).");
      return;
    }
    if (trimmedPin.length < 4) {
      setErrorMsg("Masukkan PIN ujian minimal 4 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/student/exam/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_code: normalizedCode,
          pin: trimmedPin,
          ...(normalizedToken.length > 0 ? { active_token: normalizedToken } : {}),
        }),
      });

      const body = (await response.json()) as ApiResponseEnvelope<LookupResponseData>;
      if (!response.ok || !body.ok || !body.data) {
        setErrorCode(body.error?.code ?? null);
        setErrorMsg(body.error?.message ?? "Gagal memeriksa sesi ujian.");
        return;
      }

      setSessionCode(normalizedCode);
      setActiveToken(normalizedToken);
      setLookupData(body.data);
      setSelectedStudent(null);
      setStudentSearch("");
      setStep("pick-student");
    } catch {
      setErrorMsg("Koneksi gagal. Periksa jaringan internet Anda lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinExam() {
    if (!lookupData || !selectedStudent || !prepConfirmed) {
      return;
    }

    setErrorMsg(null);
    setErrorCode(null);
    setSubmitting(true);

    const normalizedCode = sessionCode.trim().toUpperCase();
    const trimmedPin = pin.trim();
    const normalizedToken = activeToken.trim().toUpperCase();

    try {
      const response = await fetch("/api/v1/student/exam/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          session_code: normalizedCode,
          pin: trimmedPin,
          ...(normalizedToken.length > 0 ? { active_token: normalizedToken } : {}),
          student_id: selectedStudent.id,
        }),
      });

      const body = (await response.json()) as ApiResponseEnvelope<StudentExamPayloadDto>;
      if (!response.ok || !body.ok || !body.data) {
        setErrorCode(body.error?.code ?? null);
        setErrorMsg(body.error?.message ?? "Gagal memulai sesi ujian.");
        return;
      }

      await saveJoinedExamPayload({
        payload: body.data,
        studentId: selectedStudent.id,
        studentName: selectedStudent.full_name,
        sessionCode: normalizedCode,
      });

      router.push("/ruang-ujian");
    } catch {
      setErrorMsg("Koneksi gagal saat mengunduh soal. Periksa jaringan lalu coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full flex-col">
      {/* Minimal 48px Centered Header */}
      <header className="bg-elevated border-hairline flex h-12 w-full shrink-0 items-center justify-center border-b px-4">
        <div className="flex items-center gap-2">
          <LokaAjarMark className="h-5 w-5" />
          <span className="text-text-primary text-sm font-semibold">
            LokaAjar · Ruang Ujian Siswa
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-4">
        {existingAttempt && (
          <div
            data-testid="resume-existing-exam-banner"
            className="bg-brand-tint border-brand/30 flex items-center justify-between gap-3 rounded-md border p-3"
          >
            <div className="min-w-0">
              <p className="text-text-primary truncate text-xs font-semibold">
                Sesi aktif: {existingAttempt.title}
              </p>
              <p className="text-text-secondary truncate text-xs">{existingAttempt.student_name}</p>
            </div>
            <Link
              href="/ruang-ujian"
              className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-xs font-semibold"
            >
              Lanjutkan
            </Link>
          </div>
        )}

        {step === "lookup" && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary text-xs font-medium tabular-nums">
                Langkah 1 dari 2 · Masuk Sesi Ujian
              </span>
            </div>

            <section
              aria-label="Formulir masuk ujian"
              className="bg-elevated border-hairline flex flex-col gap-4 rounded-lg border p-4"
            >
              <div className="flex flex-col gap-1">
                <h1 className="text-text-primary text-lg font-semibold">Masuk Ruang Ujian</h1>
                <p className="text-text-secondary text-sm leading-relaxed">
                  Masukkan Kode Sesi dan PIN yang diberikan oleh guru atau pengawas ujian.
                </p>
              </div>

              <form
                data-testid="exam-lookup-form"
                onSubmit={handleLookupSubmit}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="session_code" className="text-text-primary text-sm font-semibold">
                    Kode Sesi
                  </label>
                  <input
                    id="session_code"
                    name="session_code"
                    data-testid="input-session-code"
                    type="text"
                    required
                    autoCapitalize="characters"
                    autoComplete="off"
                    value={sessionCode}
                    onChange={(e) => setSessionCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: IPA8-94K2"
                    className="border-hairline bg-elevated text-text-primary placeholder:text-text-secondary focus:border-brand min-h-12 w-full rounded-md border px-3 text-base font-medium tracking-wide uppercase"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="pin" className="text-text-primary text-sm font-semibold">
                    PIN Ujian
                  </label>
                  <input
                    id="pin"
                    name="pin"
                    data-testid="input-pin"
                    type="text"
                    inputMode="numeric"
                    required
                    autoComplete="off"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Masukkan PIN sesi"
                    className="border-hairline bg-elevated text-text-primary placeholder:text-text-secondary focus:border-brand min-h-12 w-full rounded-md border px-3 text-base tabular-nums"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="active_token" className="text-text-primary text-sm font-semibold">
                    Token Pengawas{" "}
                    <span className="text-text-secondary font-normal">(Opsional)</span>
                  </label>
                  <input
                    id="active_token"
                    name="active_token"
                    data-testid="input-active-token"
                    type="text"
                    maxLength={12}
                    autoCapitalize="characters"
                    autoComplete="off"
                    value={activeToken}
                    onChange={(e) => setActiveToken(e.target.value.toUpperCase())}
                    placeholder="6 karakter (khusus PTS/PAS)"
                    className="border-hairline bg-elevated text-text-primary placeholder:text-text-secondary focus:border-brand min-h-12 w-full rounded-md border px-3 text-base tracking-wider uppercase placeholder:tracking-normal placeholder:normal-case"
                  />
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    data-testid="lookup-error"
                    className="bg-danger-bg border-danger/40 text-danger-fg rounded-md border p-3 text-sm"
                  >
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="btn-lookup-session"
                  className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 w-full cursor-pointer rounded-md px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? "Memeriksa Sesi..." : "Cari Sesi Ujian"}
                </button>
              </form>
            </section>
          </>
        )}

        {step === "pick-student" && lookupData && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-text-secondary text-xs font-medium tabular-nums">
                Langkah 1 dari 2 · Pilih Nama Peserta
              </span>
              <button
                type="button"
                data-testid="btn-back-to-lookup"
                onClick={() => {
                  setStep("lookup");
                  setErrorMsg(null);
                  setErrorCode(null);
                }}
                className="text-brand inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold underline"
              >
                Ganti Kode
              </button>
            </div>

            <section
              aria-label="Informasi sesi ujian"
              className="bg-elevated border-hairline flex flex-col gap-2 rounded-lg border p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="bg-brand-tint text-brand-on-tint border-hairline inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold">
                  {lookupData.exam_session.room_label
                    ? `${lookupData.exam_session.room_label} · `
                    : ""}
                  {lookupData.exam_session.classroom_name}
                </span>
              </div>
              <h1 className="text-text-primary text-base font-semibold">
                {lookupData.exam_session.title}
              </h1>
              <p className="text-text-secondary text-xs font-medium tabular-nums">
                {lookupData.exam_session.subject_name} · Durasi{" "}
                {lookupData.exam_session.duration_minutes} Menit
              </p>
            </section>

            <section
              aria-label="Daftar nama siswa"
              className="bg-elevated border-hairline flex flex-col gap-3 rounded-lg border p-4"
            >
              <div className="flex flex-col gap-1">
                <h2 className="text-text-primary text-sm font-semibold">Pilih Nama Anda</h2>
                <p className="text-text-secondary text-xs">
                  Pastikan Anda memilih nama Anda sendiri sebelum memulai ujian.
                </p>
              </div>

              {lookupData.students.length > 6 && (
                <input
                  type="search"
                  data-testid="input-student-search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Cari nama Anda..."
                  aria-label="Cari nama siswa"
                  className="border-hairline bg-subtle text-text-primary placeholder:text-text-secondary focus:border-brand min-h-11 w-full rounded-md border px-3 text-sm"
                />
              )}

              {filteredStudents.length === 0 ? (
                <p className="text-text-secondary py-4 text-center text-sm">
                  Nama siswa tidak ditemukan pada kelas ini.
                </p>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="Daftar siswa kelas"
                  data-testid="student-picker-list"
                  className="flex max-h-96 flex-col gap-3 overflow-y-auto"
                >
                  {filteredStudents.map((student) => (
                    <button
                      key={student.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedStudent?.id === student.id}
                      data-testid="student-option"
                      data-student-id={student.id}
                      onClick={() => {
                        setSelectedStudent(student);
                        setErrorMsg(null);
                        setErrorCode(null);
                        setStep("prep");
                      }}
                      className="border-hairline bg-elevated hover:bg-subtle hover:border-brand min-h-12 w-full cursor-pointer rounded-md border px-4 py-3 text-left text-sm font-medium transition-colors"
                    >
                      {student.full_name}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {step === "prep" && lookupData && selectedStudent && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary text-xs font-medium tabular-nums">
                Langkah 2 dari 2 · Persiapan Ujian
              </span>
              <span className="text-brand text-xs font-semibold tabular-nums">
                Kode: {sessionCode}
              </span>
            </div>

            {/* Compact Exam Identity Card */}
            <section
              aria-label="Identitas ujian dan peserta"
              className="bg-elevated border-hairline flex flex-col gap-3 rounded-lg border p-4"
            >
              <div>
                <span className="bg-brand-tint text-brand-on-tint border-hairline inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium tabular-nums">
                  {lookupData.exam_session.room_label
                    ? `${lookupData.exam_session.room_label} · `
                    : ""}
                  {lookupData.exam_session.classroom_name}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <h1 className="text-text-primary text-lg font-semibold text-balance">
                  {lookupData.exam_session.title}
                </h1>
                <p className="text-text-secondary text-xs font-medium tabular-nums">
                  {lookupData.exam_session.subject_name} · Durasi{" "}
                  {lookupData.exam_session.duration_minutes} Menit
                </p>
              </div>

              <div className="border-hairline flex items-center justify-between gap-2 border-t pt-3">
                <div className="flex min-w-0 items-center gap-2">
                  <ShieldCheckIcon className="text-success h-4 w-4 shrink-0" />
                  <span
                    data-testid="selected-student-chip"
                    className="text-text-primary truncate text-xs font-medium"
                  >
                    Peserta: {selectedStudent.full_name} ({lookupData.exam_session.classroom_name})
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="btn-change-student"
                  onClick={() => {
                    setStep("pick-student");
                    setErrorMsg(null);
                    setErrorCode(null);
                  }}
                  className="text-brand inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-semibold underline"
                >
                  Bukan saya?
                </button>
              </div>
            </section>

            {/* Mandatory Strict-Mode Checklist Card */}
            <section
              aria-label="Persiapan sebelum mulai"
              className="bg-elevated border-warning flex flex-col overflow-hidden rounded-lg border"
            >
              <div className="bg-warning-bg border-warning flex items-center gap-2 border-b px-4 py-3">
                <WarningTriangleIcon className="text-warning-fg h-5 w-5 shrink-0" />
                <h2 className="text-warning-fg text-base font-semibold">Persiapan Sebelum Mulai</h2>
              </div>

              <div className="flex flex-col gap-3 p-4">
                <ul className="flex flex-col gap-3">
                  <li className="flex items-start gap-3">
                    <BellOffIcon className="text-warning mt-0.5 h-5 w-5 shrink-0" />
                    <p className="text-text-primary text-sm leading-relaxed">
                      Aktifkan Mode Jangan Ganggu (Do Not Disturb) agar notifikasi pesan tidak
                      dianggap keluar halaman.
                    </p>
                  </li>
                  <li className="flex items-start gap-3">
                    <ShieldCheckIcon className="text-danger mt-0.5 h-5 w-5 shrink-0" />
                    <p className="text-text-primary text-sm leading-relaxed tabular-nums">
                      {lookupData.exam_session.strict_mode
                        ? `Pengawasan Ketat aktif: keluar halaman/pindah aplikasi ${lookupData.exam_session.max_strikes} kali akan mengunci ujian hingga dibuka guru.`
                        : "Tetap jaga fokus pada halaman ujian hingga Anda menekan Kumpulkan Ujian."}
                    </p>
                  </li>
                  <li className="flex items-start gap-3">
                    <CloudDoneIcon className="text-success mt-0.5 h-5 w-5 shrink-0" />
                    <p className="text-text-primary text-sm leading-relaxed">
                      Jawaban otomatis tersimpan di HP Anda meski sinyal terputus sementara.
                    </p>
                  </li>
                </ul>

                <label className="bg-subtle border-hairline flex min-h-12 cursor-pointer items-center gap-3 rounded-md border p-3">
                  <input
                    type="checkbox"
                    data-testid="checkbox-prep-ready"
                    checked={prepConfirmed}
                    onChange={(e) => setPrepConfirmed(e.target.checked)}
                    className="border-hairline text-brand focus:ring-brand h-5 w-5 shrink-0 rounded"
                  />
                  <span className="text-text-primary text-xs leading-snug font-medium">
                    Saya sudah mengaktifkan Mode Jangan Ganggu dan siap memulai ujian.
                  </span>
                </label>
              </div>
            </section>

            {errorMsg && (
              <div
                role="alert"
                data-testid="join-error"
                className="bg-danger-bg border-danger/40 text-danger-fg flex flex-col gap-1 rounded-md border p-3 text-sm"
              >
                <span className="font-semibold">
                  {errorCode === "DEVICE_MISMATCH"
                    ? "Perangkat Tidak Cocok"
                    : "Tidak Dapat Memulai Ujian"}
                </span>
                <span>{errorMsg}</span>
              </div>
            )}
          </>
        )}
      </main>

      {step === "prep" && lookupData && selectedStudent && (
        <footer className="bg-elevated border-hairline sticky bottom-0 z-20 w-full border-t px-4 py-3">
          <div className="mx-auto w-full max-w-md">
            <button
              type="button"
              disabled={!prepConfirmed || submitting}
              data-testid="btn-start-exam"
              onClick={handleJoinExam}
              className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{submitting ? "Memuat Soal..." : "Mulai Ujian"}</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
