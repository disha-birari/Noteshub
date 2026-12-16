"use client";

import React, { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { getCachedUserProfile, getCurriculumProgress, Subject } from '@/lib/curriculumData';
import { subscribeUserFlashcardDecks, SM2Deck } from '@/lib/spacedRepetition';
import {
  Activity,
  Bookmark,
  BookOpen,
  Brain,
  CalendarRange,
  Clock,
  Compass,
  FileText,
  Folder,
  Layers,
  MessageSquareText,
  Mic,
  Search,
  Settings,
  Timer,
  Users,
  X,
} from 'lucide-react';

const QUICK_ROUTES = [
  { label: 'Dashboard (For You)', path: '/dashboard', icon: Compass },
  { label: 'Performance AI (Readiness)', path: '/dashboard/performance', icon: Activity },
  { label: 'AI Study Tutor (Ask My Library)', path: '/dashboard/ai', icon: MessageSquareText },
  { label: 'Voice Study Assistant', path: '/dashboard/voice', icon: Mic },
  { label: 'AI Study Center', path: '/dashboard/ai-tools', icon: Brain },
  { label: 'Exam Blueprint & PYQs', path: '/dashboard/ai-tools/blueprint', icon: BookOpen },
  { label: 'Study Planner', path: '/dashboard/planner', icon: CalendarRange },
  { label: 'PYQ Weightage Predictor', path: '/dashboard/pyq', icon: Activity },
  { label: 'Study Circles', path: '/dashboard/circles', icon: Users },
  { label: 'Focus Space (Pomodoro)', path: '/dashboard/focus', icon: Timer },
  { label: 'My Library', path: '/dashboard/library', icon: Folder },
  { label: 'Saved Notes', path: '/dashboard/saved', icon: Bookmark },
  { label: 'Study Activity & Analytics', path: '/dashboard/activity', icon: Clock },
  { label: 'Settings', path: '/dashboard/settings', icon: Settings },
];

export function openCommandPalette(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('noteshub:open-command-palette'));
  }
}

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<Array<{ id: string; title: string; subject: string }>>([]);
  const [circles, setCircles] = useState<Array<{ id: string; name: string }>>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [decks, setDecks] = useState<SM2Deck[]>([]);

  const router = useRouter();
  const { user } = useAuth();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onCustomOpen = () => setOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('noteshub:open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('noteshub:open-command-palette', onCustomOpen);
    };
  }, []);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;

    const loadIndex = async () => {
      try {
        const [notesSnap, circlesSnap] = await Promise.all([
          getDocs(query(collection(db, 'notes'), where('status', '==', 'published'), limit(25))),
          getDocs(query(collection(db, 'circles'), limit(15))),
        ]);
        if (!active) return;
        const prof = getCachedUserProfile(user.uid);
        setSubjects(getCurriculumProgress(user.uid, prof.branch, prof.semester));
        setNotes(
          notesSnap.docs.map((d) => {
            const data = d.data() as { title?: string; subject?: string };
            return { id: d.id, title: data.title || 'Note', subject: data.subject || 'General' };
          })
        );
        setCircles(
          circlesSnap.docs.map((d) => ({
            id: d.id,
            name: (d.data() as { name?: string }).name || 'Study Circle',
          }))
        );
      } catch {
        // Offline / unindexed fallback
      }
    };

    void loadIndex();
    const unsubDecks = subscribeUserFlashcardDecks(user.uid, (d) => {
      if (active) setDecks(d);
    });

    return () => {
      active = false;
      unsubDecks();
    };
  }, [open, user]);

  if (!open) return null;

  const go = (path: string) => {
    setOpen(false);
    router.push(path);
  };

  return (
    <div
      className="fixed inset-0 z-[220] bg-slate-900/50 backdrop-blur-xs flex items-start justify-center pt-20 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#1C1C1A] border border-[#E5E5DF] dark:border-[#2E2E2A] rounded-2xl shadow-2xl overflow-hidden"
      >
        <Command label="Noteshub Global Command Palette" className="flex flex-col">
          <div className="flex items-center gap-2.5 px-4 border-b border-[#E5E5DF] dark:border-[#2E2E2A]">
            <Search size={16} className="text-[#8A8A83] shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Jump to notes, subjects, AI tools, study circles, or flashcards..."
              className="w-full h-12 bg-transparent text-sm text-[#141413] dark:text-[#F6F6F3] placeholder-[#8A8A83] outline-none"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 text-[#8A8A83] hover:text-[#141413] dark:hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <Command.List className="max-h-96 overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-8 text-center text-xs text-[#8A8A83]">
              No matching pages, notes, subjects, or decks found.
            </Command.Empty>

            <Command.Group
              heading="Pages & AI Tools"
              className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] px-2 py-1"
            >
              {QUICK_ROUTES.map((item) => (
                <Command.Item
                  key={item.path}
                  value={item.label}
                  onSelect={() => go(item.path)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F6F6F3] cursor-pointer aria-selected:bg-[#EEF2FF] aria-selected:text-[#1D4ED8] dark:aria-selected:bg-[#272725]"
                >
                  <item.icon size={14} className="shrink-0" />
                  <span>{item.label}</span>
                </Command.Item>
              ))}
            </Command.Group>

            {subjects.length > 0 && (
              <Command.Group
                heading="Subjects"
                className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] px-2 py-1"
              >
                {subjects.map((s) => (
                  <Command.Item
                    key={s.id}
                    value={`${s.code} ${s.name}`}
                    onSelect={() =>
                      go(
                        `/dashboard/ai-tools/workspace?subjectId=${s.id}&unitId=${
                          s.units[0]?.id || 'unit_1'
                        }`
                      )
                    }
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F6F6F3] cursor-pointer aria-selected:bg-[#EEF2FF] aria-selected:text-[#1D4ED8]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <BookOpen size={14} className="shrink-0" />
                      {s.name}
                    </span>
                    <span className="text-[10px] font-mono text-[#8A8A83]">{s.code}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {notes.length > 0 && (
              <Command.Group
                heading="Notes (Open in Split-Screen Viewer)"
                className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] px-2 py-1"
              >
                {notes.map((n) => (
                  <Command.Item
                    key={n.id}
                    value={`${n.title} ${n.subject}`}
                    onSelect={() => go(`/dashboard/viewer?noteId=${n.id}`)}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F6F6F3] cursor-pointer aria-selected:bg-[#EEF2FF] aria-selected:text-[#1D4ED8]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <FileText size={14} className="shrink-0" />
                      {n.title}
                    </span>
                    <span className="text-[10px] text-[#8A8A83] shrink-0">{n.subject}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {decks.length > 0 && (
              <Command.Group
                heading="SM-2 Flashcard Decks"
                className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] px-2 py-1"
              >
                {decks.map((d) => (
                  <Command.Item
                    key={d.id}
                    value={`flashcards ${d.title} ${d.subject}`}
                    onSelect={() =>
                      go(
                        d.noteId
                          ? `/dashboard/viewer?noteId=${d.noteId}&tab=flashcards`
                          : '/dashboard/library?tab=saved'
                      )
                    }
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F6F6F3] cursor-pointer aria-selected:bg-[#EEF2FF] aria-selected:text-[#1D4ED8]"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Layers size={14} className="shrink-0" />
                      {d.title}
                    </span>
                    <span className="text-[10px] text-[#8A8A83] shrink-0">
                      {d.cards.length} cards
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {circles.length > 0 && (
              <Command.Group
                heading="Study Circles"
                className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] px-2 py-1"
              >
                {circles.map((c) => (
                  <Command.Item
                    key={c.id}
                    value={`circle ${c.name}`}
                    onSelect={() => go(`/dashboard/circles/chat?id=${c.id}`)}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#141413] dark:text-[#F6F6F3] cursor-pointer aria-selected:bg-[#EEF2FF] aria-selected:text-[#1D4ED8]"
                  >
                    <Users size={14} className="shrink-0" />
                    <span>{c.name}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
