"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, MonitorCheck, RefreshCw } from "lucide-react";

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
import { ApiClientError, fetchApiJson } from "../providers";
import { QrSvg } from "./qr-svg";
import { type ExamSessionItem, type RotateTokenResponse } from "./types";

export interface ExamShareModalProps {
  session: ExamSessionItem | null;
  rememberedPin?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTokenRotated?: (sessionId: string, nextToken: string) => void;
}

/**
 * QR, Session Code, PIN, Student Join Link, and Token Rotator modal (`SCR-07`).
 */
export function ExamShareModal({
  session,
  rememberedPin,
  open,
  onOpenChange,
  onTokenRotated,
}: ExamShareModalProps) {
  const queryClient = useQueryClient();
  const [origin, setOrigin] = React.useState("");
  const [copiedField, setCopiedField] = React.useState<"code" | "url" | "token" | null>(null);
  const [rotateError, setRotateError] = React.useState<string | null>(null);
  const [localToken, setLocalToken] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  React.useEffect(() => {
    setRotateError(null);
    setLocalToken(session?.active_token ?? null);
  }, [session?.id, session?.active_token, open]);

  const rotateTokenMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      return fetchApiJson<RotateTokenResponse>(`/api/v1/exam-sessions/${sessionId}/rotate-token`, {
        method: "POST",
      });
    },
    onSuccess: async (data) => {
      setRotateError(null);
      setLocalToken(data.active_token);
      onTokenRotated?.(data.exam_session_id, data.active_token);
      await queryClient.invalidateQueries({ queryKey: ["exam-sessions"] });
      await queryClient.invalidateQueries({
        queryKey: ["exam-session-monitor", data.exam_session_id],
      });
    },
    onError: (err) => {
      setRotateError(err instanceof ApiClientError ? err.message : "Gagal memutar token sesi.");
    },
  });

  if (!session) return null;

  const relativeJoinPath = `/masuk-ujian?code=${encodeURIComponent(session.session_code)}`;
  const fullJoinUrl = origin ? `${origin}${relativeJoinPath}` : relativeJoinPath;
  const activeToken = localToken ?? session.active_token;

  const handleCopy = async (field: "code" | "url" | "token", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard API may be restricted in non-HTTPS contexts
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="exam-share-modal">
        <DialogHeader>
          <DialogTitle>Bagikan Kode Ujian &amp; Tautan Siswa</DialogTitle>
          <DialogDescription>
            {session.title} · {session.classroom_name ?? "Kelas"} ·{" "}
            {session.subject_name ?? "Mapel"}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-5">
          {/* QR & Session Code */}
          <div className="border-hairline bg-subtle/40 flex flex-col items-center gap-4 rounded-lg border p-4 sm:flex-row">
            <div className="shrink-0">
              <QrSvg
                value={fullJoinUrl}
                size={144}
                label={`Kode QR untuk masuk ujian ${session.session_code}`}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div>
                <span className="text-text-secondary text-xs font-medium">Kode Sesi Ujian</span>
                <div className="mt-1 flex items-center gap-2">
                  <span
                    className="text-brand text-2xl font-bold tracking-wider tabular-nums"
                    data-testid="share-session-code"
                  >
                    {session.session_code}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleCopy("code", session.session_code)}
                    aria-label="Salin kode sesi"
                  >
                    {copiedField === "code" ? (
                      <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedField === "code" ? "Tersalin" : "Salin"}</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="tabular-nums">
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  <span>PIN: {rememberedPin ?? "Sesuai konfigurasi sesi"}</span>
                </Badge>
                <Badge
                  variant={session.strict_mode ? "warning" : "default"}
                  className="tabular-nums"
                >
                  {session.strict_mode
                    ? `Mode Ketat (${session.max_strikes}-Strike)`
                    : "Mode Standar"}
                </Badge>
              </div>
            </div>
          </div>

          {/* Copyable Student Link */}
          <div className="flex flex-col gap-1.5">
            <span className="text-text-primary text-xs font-medium">Tautan Langsung Siswa</span>
            <div className="border-hairline bg-subtle flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <code
                className="text-text-primary min-w-0 truncate text-xs"
                data-testid="share-student-url"
              >
                {fullJoinUrl}
              </code>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => handleCopy("url", fullJoinUrl)}
                className="shrink-0"
              >
                {copiedField === "url" ? (
                  <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedField === "url" ? "Tersalin" : "Salin Tautan"}</span>
              </Button>
            </div>
          </div>

          {/* Active Token Rotator */}
          {(activeToken !== null || session.status === "OPEN") && (
            <div className="border-brand/30 bg-brand-tint flex flex-col justify-between gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center">
              <div className="flex flex-col gap-0.5">
                <span className="text-brand-on-tint text-xs font-medium">Token Sesi Pengawas</span>
                <span className="text-brand-on-tint text-lg font-bold tracking-wider tabular-nums">
                  {activeToken ?? "Belum diterbitkan (opsional untuk Ujian Kelas)"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {activeToken && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleCopy("token", activeToken)}
                  >
                    {copiedField === "token" ? (
                      <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Salin</span>
                  </Button>
                )}
                {session.status === "OPEN" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    disabled={rotateTokenMutation.isPending}
                    onClick={() => rotateTokenMutation.mutate(session.id)}
                    data-testid="rotate-token-btn"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${rotateTokenMutation.isPending ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{activeToken ? "Putar Token" : "Buat Token"}</span>
                  </Button>
                )}
              </div>
            </div>
          )}

          {rotateError && (
            <p className="text-danger-fg text-xs" role="alert">
              {rotateError}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
          {session.status === "OPEN" && (
            <Link
              href={`/ujian/${session.id}/pantau`}
              onClick={() => onOpenChange(false)}
              className="bg-brand text-primary-foreground hover:bg-brand-hover inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors"
            >
              <MonitorCheck className="h-4 w-4" aria-hidden="true" />
              <span>Pantau Langsung</span>
            </Link>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
