"use client";

import React, { useEffect, useState } from 'react';
import {
  buildExamCheatSheet,
  ExamCheatSheet,
  loadCheatSheet,
} from '@/lib/cheatSheet';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckSquare,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';

interface ExamCheatSheetModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  subject: string;
  branch?: string;
  semester?: string;
}

export default function ExamCheatSheetModal({
  open,
  onClose,
  userId,
  subject,
  branch,
  semester,
}: ExamCheatSheetModalProps) {
  const [sheet, setSheet] = useState<ExamCheatSheet | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  const currentKey = `${userId}:${subject}`;
  const loading = open && Boolean(userId && subject) && loadedKey !== currentKey;

  useEffect(() => {
    if (!open || !userId || !subject) return;
    let active = true;
    void loadCheatSheet(userId, subject).then((existing) => {
      if (active) {
        setSheet(existing);
        setLoadedKey(currentKey);
      }
    });
    return () => {
      active = false;
    };
  }, [open, userId, subject, currentKey]);

  if (!open) return null;

  const handleBuild = async () => {
    if (building) return;
    setBuilding(true);
    try {
      const built = await buildExamCheatSheet({
        userId,
        subject,
        branch,
        semester,
      });
      setSheet(built);
      toast.success('1-Page Exam-Eve Cheat-Sheet compiled & cached offline!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to build cheat-sheet.');
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 print:static print:bg-white print:p-0">
      <div className="bg-white border border-[#E5E5DF] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl print:border-0 print:shadow-none print:max-h-none print:max-w-none">
        {/* Toolbar (hidden when printing) */}
        <div className="px-5 py-3.5 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-3 bg-[#FBFBF9] print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet size={18} className="text-[#1D4ED8] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#141413] truncate">
                Exam-Eve Cheat-Sheet · {subject}
              </h2>
              {sheet && (
                <p className="text-[11px] text-[#575752]">
                  Compiled from {sheet.mistakeCountUsed} mistakes · {sheet.highlightCountUsed} highlights · {sheet.vectorChunkCountUsed} note chunks (Offline ready)
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={building}
              onClick={() => void handleBuild()}
              className="h-8 px-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {building ? (
                <>
                  <Loader2 size={13} className="animate-spin" /> Compiling...
                </>
              ) : (
                <>
                  {sheet ? <RefreshCw size={13} /> : <Sparkles size={13} />}
                  {sheet ? 'Rebuild Sheet' : 'Build 1-Page Cheat-Sheet'}
                </>
              )}
            </button>
            {sheet && (
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-3 rounded-lg bg-[#141413] hover:bg-[#272725] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={13} /> Print / PDF
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-lg border border-[#E5E5DF] flex items-center justify-center text-[#575752] hover:text-[#141413] cursor-pointer"
              aria-label="Close cheat-sheet"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Body (2-column A4/Letter print-ready layout) */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 print:overflow-visible print:p-2">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#575752]">
              <Loader2 size={24} className="animate-spin text-[#1D4ED8]" />
              <span className="text-xs">Loading cheat-sheet...</span>
            </div>
          ) : !sheet ? (
            <div className="py-16 text-center space-y-3">
              <FileSpreadsheet size={32} className="mx-auto text-[#8A8A83]" />
              <p className="text-sm font-semibold text-[#141413]">
                No cheat-sheet compiled for {subject} yet
              </p>
              <p className="text-xs text-[#575752] max-w-md mx-auto">
                Click &quot;Build 1-Page Cheat-Sheet&quot; to combine your quiz/mock-exam mistakes, PDF viewer highlights, and library formulas into an offline printable sheet.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="hidden print:flex items-center justify-between border-b border-black pb-1.5 mb-2">
                <h1 className="text-base font-bold">{sheet.subject} — 1-Page Exam-Eve Cheat-Sheet</h1>
                <span className="text-[10px]">Noteshub Revision Sheet</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
                {/* Formulas & Rules */}
                <section className="p-3.5 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] space-y-2 print:border-slate-300">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
                    Formulas, Equations &amp; Syntax
                  </h3>
                  {sheet.formulas.length > 0 ? (
                    <div className="space-y-2">
                      {sheet.formulas.map((f, idx) => (
                        <div key={idx} className="text-xs border-b border-[#E5E5DF] last:border-b-0 pb-1.5 last:pb-0">
                          <p className="font-semibold text-[#141413]">{f.name}</p>
                          <code className="block text-[11px] font-mono bg-white border border-[#E5E5DF] px-2 py-1 rounded mt-0.5 text-[#141413]">
                            {f.expression}
                          </code>
                          {f.whenToUse && (
                            <p className="text-[11px] text-[#575752] mt-0.5">{f.whenToUse}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8A8A83]">No formulas extracted.</p>
                  )}
                </section>

                {/* Top Mistakes & Traps */}
                <section className="p-3.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2]/50 space-y-2 print:border-slate-300">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#BE123C] flex items-center gap-1.5">
                    <AlertTriangle size={13} /> Top Mistakes &amp; Traps to Avoid
                  </h3>
                  {sheet.topMistakes.length > 0 ? (
                    <div className="space-y-2">
                      {sheet.topMistakes.map((m, idx) => (
                        <div key={idx} className="text-xs border-b border-[#FECDD3]/60 last:border-b-0 pb-1.5 last:pb-0">
                          <p className="font-semibold text-[#9F1239]">Trap: {m.trap}</p>
                          <p className="text-[#141413] mt-0.5">Fix: {m.fix}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8A8A83]">No prior quiz mistakes logged yet.</p>
                  )}
                </section>

                {/* Must-Remember Definitions */}
                <section className="p-3.5 rounded-xl border border-[#E5E5DF] bg-white space-y-2 print:border-slate-300">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#141413]">
                    Must-Remember Definitions &amp; Rules
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#141413] list-disc pl-4">
                    {sheet.keyDefinitions.map((def, idx) => (
                      <li key={idx}>{def}</li>
                    ))}
                  </ul>
                </section>

                {/* Last-Minute Exam Checklist */}
                <section className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2 print:border-slate-300">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                    <CheckSquare size={13} /> Last-Minute Exam Checklist
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#141413]">
                    {sheet.examChecklist.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1 w-2 h-2 rounded-xs border border-emerald-600 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
