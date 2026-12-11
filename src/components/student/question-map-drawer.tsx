"use client";

import * as React from "react";
import { CloseIcon } from "@/components/student/icons";
import type { StoredExamAnswer } from "@/lib/student-exam-db";
import type { StudentExamQuestionDto } from "@/modules/exam-engine/serializer";

export interface QuestionMapDrawerProps {
  open: boolean;
  questions: StudentExamQuestionDto[];
  answersByQuestionId: Record<string, StoredExamAnswer>;
  currentIndex: number;
  onSelectQuestion: (index: number) => void;
  onClose: () => void;
  onRequestSubmit: () => void;
}

export function isQuestionAnswered(answer: StoredExamAnswer | undefined): boolean {
  if (!answer || !answer.answer_payload) {
    return false;
  }
  const payload = answer.answer_payload;
  if ("selected_key" in payload) {
    return Boolean(payload.selected_key);
  }
  if ("text" in payload) {
    return payload.text.trim().length > 0;
  }
  if ("pairs" in payload) {
    return payload.pairs.length > 0;
  }
  return false;
}

export function QuestionMapDrawer({
  open,
  questions,
  answersByQuestionId,
  currentIndex,
  onSelectQuestion,
  onClose,
  onRequestSubmit,
}: QuestionMapDrawerProps) {
  if (!open) {
    return null;
  }

  let answeredCount = 0;
  let flaggedCount = 0;

  for (const q of questions) {
    const ans = answersByQuestionId[q.session_question_id];
    if (isQuestionAnswered(ans)) {
      answeredCount += 1;
    }
    if (ans?.is_flagged_unsure) {
      flaggedCount += 1;
    }
  }

  const unansweredCount = questions.length - answeredCount;

  return (
    <div
      data-testid="question-map-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Peta nomor soal"
      className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50 sm:items-center sm:justify-center"
    >
      <div className="bg-elevated border-hairline flex max-h-[85vh] w-full max-w-md flex-col rounded-t-lg border shadow-none sm:rounded-lg">
        <div className="border-hairline flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-text-primary text-base font-semibold">Daftar Nomor Soal</h2>
            <p className="text-text-secondary text-xs tabular-nums">
              Terjawab {answeredCount} · Ragu-ragu {flaggedCount} · Kosong {unansweredCount}
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup daftar soal"
            data-testid="btn-close-question-map"
            onClick={onClose}
            className="border-hairline bg-subtle text-text-primary inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-success-bg border-success inline-block h-3 w-3 rounded border" />
            <span>Terjawab</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-warning-bg border-warning inline-block h-3 w-3 rounded border" />
            <span>Ragu-ragu</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-subtle border-hairline inline-block h-3 w-3 rounded border" />
            <span>Belum dijawab</span>
          </span>
        </div>

        <div className="grid grid-cols-5 gap-3 overflow-y-auto p-4">
          {questions.map((q, idx) => {
            const ans = answersByQuestionId[q.session_question_id];
            const answered = isQuestionAnswered(ans);
            const flagged = Boolean(ans?.is_flagged_unsure);
            const isCurrent = idx === currentIndex;

            let toneClass = "bg-subtle text-text-primary border-hairline";
            if (flagged) {
              toneClass = "bg-warning-bg text-warning-fg border-warning";
            } else if (answered) {
              toneClass = "bg-success-bg text-success-fg border-success";
            }

            return (
              <button
                key={q.session_question_id}
                type="button"
                data-testid={`map-question-${idx + 1}`}
                onClick={() => {
                  onSelectQuestion(idx);
                  onClose();
                }}
                className={`min-h-12 w-full cursor-pointer rounded-md border text-sm font-semibold tabular-nums transition-colors ${toneClass} ${
                  isCurrent ? "ring-brand ring-2 ring-offset-1" : ""
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>

        <div className="border-hairline border-t p-4">
          <button
            type="button"
            data-testid="drawer-btn-submit"
            onClick={() => {
              onClose();
              onRequestSubmit();
            }}
            className="bg-brand text-primary-foreground hover:bg-brand-hover min-h-12 w-full cursor-pointer rounded-md px-4 text-sm font-semibold"
          >
            Kumpulkan Ujian
          </button>
        </div>
      </div>
    </div>
  );
}
