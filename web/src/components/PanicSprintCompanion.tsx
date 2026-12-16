"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ExamCheatSheet } from '@/lib/cheatSheet';
import { PanicSprintBlock } from '@/lib/panicMode';
import { sanitizePlanDocId } from '@/lib/studyPlanUtils';
import {
  getExamPriorityScore,
  saveDeckCardReview,
  SM2Card,
  SM2Deck,
  subscribeUserFlashcardDecks,
} from '@/lib/spacedRepetition';
import {
  AlertTriangle,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  Loader2,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';

interface PyqSummaryData {
  highYieldSummary?: string;
  repeatedTopics?: { topic: string; count: number; totalPapers?: number }[];
  units?: { unit: string; weightagePct: number; numericalPct: number }[];
}

interface PanicSprintCompanionProps {
  userId: string;
  subject: string;
  block: PanicSprintBlock;
  cheatSheet: ExamCheatSheet | null;
  buildingSheet: boolean;
  onBuildCheatSheet: () => void;
  onOpenFullCheatSheet: () => void;
}

export default function PanicSprintCompanion({
  userId,
  subject,
  block,
  cheatSheet,
  buildingSheet,
  onBuildCheatSheet,
  onOpenFullCheatSheet,
}: PanicSprintCompanionProps) {
  const router = useRouter();
  const [pyqData, setPyqData] = useState<PyqSummaryData | null>(null);
  const [decks, setDecks] = useState<SM2Deck[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const subjectSlug = sanitizePlanDocId(subject || 'general');

  useEffect(() => {
    if (!userId || !subject) return;
    let active = true;
    void getDoc(doc(db, 'users', userId, 'pyqAnalytics', subjectSlug))
      .then((snap) => {
        if (active && snap.exists()) {
          setPyqData(snap.data() as PyqSummaryData);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId, subject, subjectSlug]);

  useEffect(() => {
    if (!userId) return;
    return subscribeUserFlashcardDecks(userId, (allDecks) => {
      setDecks(allDecks);
    });
  }, [userId]);

  // Filter decks matching subject (or fallback to all decks if none match) and sort by lowest easeFactor
  const matchingDecks = decks.filter((d) => {
    const dSlug = sanitizePlanDocId(d.subject || d.title || '');
    return dSlug.includes(subjectSlug) || subjectSlug.includes(dSlug);
  });
  const sourceDecks = matchingDecks.length > 0 ? matchingDecks : decks;
  const blitzCards: { deckId: string; card: SM2Card }[] = sourceDecks
    .flatMap((d) => (d.cards || []).map((card) => ({ deckId: d.id, card })))
    .sort((a, b) => getExamPriorityScore(b.card, 1) - getExamPriorityScore(a.card, 1))
    .slice(0, 30);

  const activeEntry = blitzCards[cardIdx % Math.max(1, blitzCards.length)];

  const handleGrade = async (q: 1 | 4) => {
    if (!activeEntry) return;
    await saveDeckCardReview(userId, activeEntry.deckId, activeEntry.card.id, q, 1);
    setFlipped(false);
    setCardIdx((prev) => (prev + 1 >= blitzCards.length ? 0 : prev + 1));
    toast.success(q === 1 ? 'Queued again for immediate recall.' : 'Marked solid!');
  };

  return (
    <div className="bg-white border border-[#E5E5DF] rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#1D4ED8]">
          Phase {block.phase} Companion
        </span>
        <span className="text-[11px] font-semibold text-[#575752]">{block.title}</span>
      </div>

      {block.kind === 'cheat-sheet' && (
        <div className="space-y-2.5">
          {cheatSheet ? (
            <>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {cheatSheet.formulas.slice(0, 4).map((f, i) => (
                  <div key={i} className="p-2 rounded-lg bg-[#FBFBF9] border border-[#E5E5DF] text-xs">
                    <p className="font-semibold text-[#141413]">{f.name}</p>
                    <code className="text-[11px] font-mono text-[#1D4ED8]">{f.expression}</code>
                  </div>
                ))}
                {cheatSheet.topMistakes.slice(0, 2).map((m, i) => (
                  <div key={i} className="p-2 rounded-lg bg-[#FFF1F2]/60 border border-[#FECDD3] text-xs">
                    <p className="font-semibold text-[#9F1239] flex items-center gap-1">
                      <AlertTriangle size={11} /> {m.trap}
                    </p>
                    <p className="text-[#141413] mt-0.5">{m.fix}</p>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={onOpenFullCheatSheet}
                className="w-full h-8 rounded-lg bg-[#141413] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet size={13} /> Open Full 1-Page Sheet
              </button>
            </>
          ) : (
            <div className="p-4 rounded-lg bg-[#FBFBF9] border border-[#E5E5DF] text-center space-y-2">
              <p className="text-xs text-[#575752]">
                Compile your mistakes, highlights, and library formulas into a calm 1-page sheet.
              </p>
              <button
                type="button"
                disabled={buildingSheet}
                onClick={onBuildCheatSheet}
                className="h-8 px-3 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {buildingSheet ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                Compile Cheat-Sheet
              </button>
            </div>
          )}
        </div>
      )}

      {block.kind === 'pyq' && (
        <div className="space-y-2.5">
          {pyqData && (pyqData.repeatedTopics?.length || pyqData.units?.length) ? (
            <div className="space-y-2">
              {pyqData.highYieldSummary && (
                <p className="text-xs text-[#141413] bg-[#EEF2FF]/60 border border-[#C7D2FE] p-2.5 rounded-lg">
                  {pyqData.highYieldSummary}
                </p>
              )}
              {pyqData.repeatedTopics && pyqData.repeatedTopics.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-[#575752]">Top Repeated PYQ Topics</p>
                  {pyqData.repeatedTopics.slice(0, 4).map((t, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs p-2 rounded bg-[#FBFBF9] border border-[#E5E5DF]">
                      <span className="font-medium text-[#141413] truncate">{t.topic}</span>
                      <span className="text-[10px] font-mono text-[#1D4ED8] shrink-0">
                        {t.count}/{t.totalPapers || t.count} papers
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#575752]">
              Focus strictly on high-weightage problems and past question bank prompts for{' '}
              <span className="font-semibold text-[#141413]">{subject}</span>.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => router.push('/dashboard/pyq')}
              className="flex-1 h-8 rounded-lg border border-[#E5E5DF] bg-white hover:bg-[#FBFBF9] text-xs font-semibold text-[#141413] inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <ExternalLink size={12} /> PYQ Predictor
            </button>
            <button
              type="button"
              onClick={() => router.push('/dashboard/ai-tools/workspace')}
              className="flex-1 h-8 rounded-lg bg-[#141413] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <ExternalLink size={12} /> Mock Studio
            </button>
          </div>
        </div>
      )}

      {block.kind === 'break' && (
        <p className="text-xs text-[#575752] leading-relaxed">
          Step away from the screen for 5 minutes—drink water, stretch your shoulders, and breathe steadily before Part 2.
        </p>
      )}

      {block.kind === 'flashcards' && (
        <div className="space-y-2.5">
          {activeEntry ? (
            <>
              <div className="flex items-center justify-between text-[11px] font-mono text-[#575752]">
                <span className="inline-flex items-center gap-1">
                  <Layers size={12} className="text-[#1D4ED8]" /> Card {(cardIdx % blitzCards.length) + 1} of {blitzCards.length}
                </span>
                <span>Ease {activeEntry.card.easeFactor.toFixed(2)}</span>
              </div>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="w-full min-h-[110px] p-4 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] text-left flex flex-col justify-between gap-2 cursor-pointer"
              >
                <span className="text-[10px] font-mono uppercase text-[#1D4ED8]">
                  {flipped ? 'Answer' : 'Prompt (Click to flip)'}
                </span>
                <p className="text-xs font-semibold text-[#141413] leading-relaxed">
                  {flipped ? activeEntry.card.back : activeEntry.card.front}
                </p>
                <span className="inline-flex items-center gap-1 text-[10px] text-[#8A8A83]">
                  <RotateCw size={10} /> Flip
                </span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleGrade(1)}
                  className="h-8 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C] text-xs font-semibold cursor-pointer"
                >
                  Again (Weak)
                </button>
                <button
                  type="button"
                  onClick={() => void handleGrade(4)}
                  className="h-8 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Got It
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#575752]">
              No flashcards saved yet for {subject}. Open any note in Document Viewer to turn key lines into SM-2 flashcards.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
