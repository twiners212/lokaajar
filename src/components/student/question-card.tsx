"use client";

import * as React from "react";
import Image from "next/image";
import { SafeRichHtml, extractPlainTextFromHtml } from "@/components/student/safe-rich-html";
import type { ExamAnswerPayload, QuestionType } from "@/db/schema/types";
import type {
  StudentExamEssayOptionsDto,
  StudentExamMatchingOptionsDto,
  StudentExamMcqOptionDto,
  StudentExamQuestionDto,
} from "@/modules/exam-engine/serializer";

export interface QuestionCardProps {
  question: StudentExamQuestionDto;
  questionNumber: number;
  totalQuestions: number;
  answerPayload: ExamAnswerPayload | null;
  disabled?: boolean;
  onChangeAnswer: (payload: ExamAnswerPayload) => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  MCQ: "Pilihan Ganda",
  SHORT_ANSWER: "Isian Singkat",
  MATCHING: "Menjodohkan",
  ESSAY: "Esai / Uraian",
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export function QuestionCard({
  question,
  questionNumber,
  totalQuestions,
  answerPayload,
  disabled = false,
  onChangeAnswer,
}: QuestionCardProps) {
  const selectedMcqKey =
    answerPayload && "selected_key" in answerPayload ? answerPayload.selected_key : null;
  const textValue = answerPayload && "text" in answerPayload ? answerPayload.text : "";
  const matchingPairs = React.useMemo(
    () => (answerPayload && "pairs" in answerPayload ? answerPayload.pairs : []),
    [answerPayload]
  );

  const selectedResponseByPairId = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const pair of matchingPairs) {
      map.set(pair.pair_id, pair.response_key);
    }
    return map;
  }, [matchingPairs]);

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="Pertanyaan ujian"
        data-testid="question-stem-card"
        className="bg-elevated border-hairline flex flex-col gap-3 rounded-lg border p-4 shadow-none"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-secondary text-xs font-medium tabular-nums">
            {QUESTION_TYPE_LABELS[question.question_type]} · Soal {questionNumber} dari{" "}
            {totalQuestions}
          </span>
        </div>

        <SafeRichHtml
          html={question.stem_html}
          className="text-text-primary text-base leading-relaxed"
        />

        {question.media_signed_url && (
          <div className="border-hairline bg-subtle overflow-hidden rounded-md border p-2">
            <Image
              src={question.media_signed_url}
              alt={`Gambar soal nomor ${questionNumber}`}
              width={640}
              height={360}
              unoptimized
              className="mx-auto max-h-64 w-auto rounded object-contain"
            />
          </div>
        )}
      </section>

      {question.question_type === "MCQ" && Array.isArray(question.options) && (
        <section aria-label="Pilihan jawaban" role="radiogroup" className="flex flex-col gap-3">
          {(question.options as StudentExamMcqOptionDto[]).map((opt) => {
            const isSelected = selectedMcqKey === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                data-testid={`mcq-option-${opt.key}`}
                onClick={() => onChangeAnswer({ selected_key: opt.key })}
                className={`flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg border-2 p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? "border-brand bg-brand-tint dark:border-[#60A5FA] dark:bg-[#172554]"
                    : "border-hairline bg-elevated hover:bg-subtle"
                }`}
              >
                <span
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    isSelected
                      ? "bg-brand text-primary-foreground dark:bg-[#60A5FA] dark:text-[#0F141E]"
                      : "border-hairline bg-canvas text-text-primary border"
                  }`}
                >
                  {opt.key}
                </span>
                <SafeRichHtml
                  html={opt.label_html}
                  className="text-text-primary min-w-0 flex-1 text-[15px] leading-normal"
                />
              </button>
            );
          })}
        </section>
      )}

      {question.question_type === "SHORT_ANSWER" && (
        <section
          aria-label="Kolom isian singkat"
          className="bg-elevated border-hairline flex flex-col gap-2 rounded-lg border p-4"
        >
          <label
            htmlFor={`short-${question.session_question_id}`}
            className="text-sm font-semibold"
          >
            Jawaban Singkat
          </label>
          <input
            id={`short-${question.session_question_id}`}
            data-testid="short-answer-input"
            type="text"
            disabled={disabled}
            value={textValue}
            onChange={(e) => onChangeAnswer({ text: e.target.value })}
            placeholder="Ketik jawaban singkat Anda..."
            className="border-hairline bg-canvas text-text-primary placeholder:text-text-secondary focus:border-brand min-h-12 w-full rounded-md border px-3 text-base disabled:opacity-60"
          />
        </section>
      )}

      {question.question_type === "ESSAY" && (
        <section
          aria-label="Kolom jawaban esai"
          className="bg-elevated border-hairline flex flex-col gap-2 rounded-lg border p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`essay-${question.session_question_id}`}
              className="text-sm font-semibold"
            >
              Jawaban Esai
            </label>
            <span className="text-text-secondary text-xs tabular-nums">
              {countWords(textValue)}
              {(question.options as StudentExamEssayOptionsDto | null)?.max_words
                ? ` / ${(question.options as StudentExamEssayOptionsDto).max_words} kata`
                : " kata"}
            </span>
          </div>
          <textarea
            id={`essay-${question.session_question_id}`}
            data-testid="essay-answer-input"
            rows={6}
            disabled={disabled}
            value={textValue}
            onChange={(e) => onChangeAnswer({ text: e.target.value })}
            placeholder="Tulis jawaban uraian Anda dengan jelas..."
            className="border-hairline bg-canvas text-text-primary placeholder:text-text-secondary focus:border-brand w-full rounded-md border p-3 text-base leading-relaxed disabled:opacity-60"
          />
        </section>
      )}

      {question.question_type === "MATCHING" &&
        question.options &&
        "premises" in question.options && (
          <section aria-label="Pasangan menjodohkan" className="flex flex-col gap-3">
            {(question.options as StudentExamMatchingOptionsDto).premises.map((premise, idx) => {
              const currentResponseKey = selectedResponseByPairId.get(premise.pair_id) ?? "";
              const responses = (question.options as StudentExamMatchingOptionsDto).responses;
              return (
                <div
                  key={premise.pair_id}
                  className="bg-elevated border-hairline flex flex-col gap-2.5 rounded-lg border p-4"
                >
                  <div className="flex items-start gap-2">
                    <span className="bg-subtle text-text-secondary inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums">
                      {idx + 1}
                    </span>
                    <SafeRichHtml
                      html={premise.premise_html}
                      className="text-text-primary min-w-0 flex-1 text-sm leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`match-${question.session_question_id}-${premise.pair_id}`}
                      className="text-text-secondary text-xs font-medium"
                    >
                      Pilih pasangan jawaban:
                    </label>
                    <select
                      id={`match-${question.session_question_id}-${premise.pair_id}`}
                      data-testid={`matching-select-${premise.pair_id}`}
                      disabled={disabled}
                      value={currentResponseKey}
                      onChange={(e) => {
                        const nextKey = e.target.value;
                        const nextMap = new Map(selectedResponseByPairId);
                        if (nextKey) {
                          nextMap.set(premise.pair_id, nextKey);
                        } else {
                          nextMap.delete(premise.pair_id);
                        }
                        const pairs = Array.from(nextMap.entries()).map(
                          ([pair_id, response_key]) => ({
                            pair_id,
                            response_key,
                          })
                        );
                        onChangeAnswer({ pairs });
                      }}
                      className="border-hairline bg-canvas text-text-primary focus:border-brand min-h-12 w-full rounded-md border px-3 text-sm disabled:opacity-60"
                    >
                      <option value="">-- Pilih jawaban --</option>
                      {responses.map((resp) => (
                        <option key={resp.response_key} value={resp.response_key}>
                          {extractPlainTextFromHtml(resp.response_html)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </section>
        )}
    </div>
  );
}
