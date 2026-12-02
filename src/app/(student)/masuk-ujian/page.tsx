import * as React from "react";
import { ExamEntryGate } from "@/components/student/exam-entry-gate";

export default function StudentExamEntryPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto flex min-h-screen w-full max-w-md items-center justify-center px-4">
          <p className="text-text-secondary text-sm">Memuat gerbang ujian...</p>
        </div>
      }
    >
      <ExamEntryGate />
    </React.Suspense>
  );
}
