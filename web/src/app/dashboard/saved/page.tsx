"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Bookmark, ExternalLink, Trash2, Loader2, Search, X, Layers, Sparkles } from 'lucide-react';
import { pruneMissingNoteReferences, toggleBookmark } from '@/lib/engagement';
import { useMounted } from '@/hooks/useMounted';
import { matchesTokenInText } from '@/lib/noteUtils';
import {
  cacheSavedNotesOffline,
  getCachedSavedNotesOffline,
} from '@/lib/offlineCache';
import {
  ExamScheduleRef,
  getDeckExamPeakInfo,
  SM2Deck,
  subscribeUserFlashcardDecks,
} from '@/lib/spacedRepetition';

interface SavedNoteItem {
  id: string;
  title?: string;
  subject?: string;
  url?: string;
}

export default function SavedNotesPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [savedNotes, setSavedNotes] = useState<SavedNoteItem[]>([]);
  const [flashcardDecks, setFlashcardDecks] = useState<SM2Deck[]>([]);
  const [studyPlans, setStudyPlans] = useState<ExamScheduleRef[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(true);
  const mounted = useMounted();

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;
    let active = true;

    void getCachedSavedNotesOffline<SavedNoteItem>(user.uid).then((cached) => {
      if (active && cached && typeof navigator !== 'undefined' && !navigator.onLine) {
        setSavedNotes(cached);
        setLoadingData(false);
      }
    });

    const unsubscribe = onSnapshot(
      collection(db, 'users', user.uid, 'bookmarks'),
      (snapshot) => {
        const notes = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SavedNoteItem, 'id'>),
        }));
        setSavedNotes(notes);
        setLoadingData(false);
        void cacheSavedNotesOffline(user.uid, notes);

        if (notes.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
          void pruneMissingNoteReferences(
            user.uid,
            notes.map((n) => n.id)
          ).then((missingIds) => {
            if (active && missingIds.size > 0) {
              setSavedNotes((prev) => {
                const filtered = prev.filter((n) => !missingIds.has(n.id));
                void cacheSavedNotesOffline(user.uid, filtered);
                return filtered;
              });
            }
          });
        }
      },
      () => {
        void getCachedSavedNotesOffline<SavedNoteItem>(user.uid).then((cached) => {
          if (active && cached) {
            setSavedNotes(cached);
          }
          if (active) setLoadingData(false);
        });
      }
    );

    const unsubDecks = subscribeUserFlashcardDecks(user.uid, (decks) => {
      setFlashcardDecks(decks);
    });

    const unsubPlans = onSnapshot(
      collection(db, 'users', user.uid, 'studyPlans'),
      (snap) => {
        setStudyPlans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as ExamScheduleRef) })));
      },
      () => {}
    );

    return () => {
      active = false;
      unsubscribe();
      unsubDecks();
      unsubPlans();
    };
  }, [user, mounted]);

  const removeBookmark = async (noteId: string) => {
    if (user) {
      await toggleBookmark(user.uid, noteId, {});
    }
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const filteredSaved = savedNotes.filter((note) => {
    if (!searchQuery.trim()) return true;
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tokens.every(
      (tok) => matchesTokenInText(note.title, tok) || matchesTokenInText(note.subject, tok)
    );
  });

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-5xl mx-auto w-full space-y-6">
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Bookmarks
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">Saved Notes</h1>
            <p className="text-sm text-[#575752]">Quick access to your bookmarked study files and syllabi.</p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved notes or subjects..."
              className="w-full pl-9 pr-8 h-10 bg-white border border-[#E5E5DF] rounded-lg text-xs font-medium outline-none focus:border-[#1D4ED8]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8A83] hover:text-[#141413] cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 gap-3">
          {flashcardDecks.length > 0 && (
            <section className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] space-y-3 mb-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers size={16} className="text-[#1D4ED8]" />
                  <h2 className="text-sm font-bold text-[#141413]">Exam-Synced Flashcard Decks</h2>
                </div>
                <span className="text-[11px] font-mono text-[#575752]">
                  {flashcardDecks.length} {flashcardDecks.length === 1 ? 'deck' : 'decks'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {flashcardDecks.map((deck) => {
                  const peak = getDeckExamPeakInfo(deck, studyPlans);
                  const hasNearExam = peak.daysUntilExam !== null && peak.daysUntilExam <= 3;
                  return (
                    <div
                      key={deck.id}
                      className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 ${
                        hasNearExam
                          ? 'bg-[#EEF2FF]/60 border-[#C7D2FE]'
                          : 'bg-[#FBFBF9] border-[#E5E5DF]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#141413] truncate">{deck.title || deck.subject}</p>
                        <p className="text-[11px] text-[#575752] truncate">{deck.subject}</p>
                        {hasNearExam ? (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1D4ED8] text-white text-[10px] font-semibold">
                            <Sparkles size={10} />
                            {peak.daysUntilExam === 0
                              ? 'Exam today'
                              : peak.daysUntilExam === 1
                              ? 'Exam tomorrow'
                              : `Exam in ${peak.daysUntilExam} days`}{' '}
                            · {peak.highRiskCount} high-risk cards queued for peak recall
                          </span>
                        ) : (
                          <span className="mt-1 inline-block text-[10px] font-mono text-[#8A8A83]">
                            {deck.cards?.length || 0} cards · {peak.dueCount} due now
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          router.push(`/dashboard/viewer?noteId=${encodeURIComponent(deck.noteId || deck.id)}&tab=flashcards`)
                        }
                        className="h-8 px-3 bg-[#141413] text-white rounded-lg text-[11px] font-semibold shrink-0 hover:bg-[#272725] cursor-pointer"
                      >
                        Review
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {loadingData ? (
            <div className="flex justify-center py-20 text-[#8A8A83]">
              <Loader2 className="animate-spin" size={28} />
            </div>
          ) : filteredSaved.length > 0 ? (
            filteredSaved.map((note) => (
              <div
                key={note.id}
                className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-[#C7D2FE] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center shrink-0">
                    <Bookmark size={18} fill="currentColor" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#141413] truncate">{note.title}</h3>
                    <p className="text-xs text-[#575752]">{note.subject}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/viewer?noteId=${note.id}`)}
                    className="h-9 px-3.5 bg-[#141413] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#272725] transition-colors cursor-pointer"
                  >
                    <ExternalLink size={14} /> Open Note
                  </button>
                  <button
                    type="button"
                    onClick={() => removeBookmark(note.id)}
                    aria-label="Remove bookmark"
                    className="h-9 w-9 border border-[#E5E5DF] text-[#8A8A83] hover:text-[#BE123C] hover:bg-[#FFF1F2] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="py-16 text-center flex flex-col items-center gap-3 border border-dashed border-[#D6D6CE] rounded-xl bg-white">
              <div className="w-11 h-11 bg-[#F1F1EC] text-[#8A8A83] rounded-lg flex items-center justify-center">
                <Bookmark size={20} />
              </div>
              <p className="text-sm text-[#575752] font-medium">No saved notes yet.</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
