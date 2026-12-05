"use client";

import { useState, useEffect, useMemo, Suspense } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter, useSearchParams } from 'next/navigation';
import { db } from '@/lib/firebase';
import { doc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Loader2,
  Plus,
  TrendingUp,
  ExternalLink,
  Trash2,
  Bookmark,
  Target,
  Calendar,
  Award,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import UploadNoteModal from '@/components/UploadNoteModal';
import Sidebar from '@/components/Sidebar';
import SemesterSubjectNotesGrid from '@/components/SemesterSubjectNotesGrid';
import {
  EngagedNoteSnapshot,
  pruneMissingNoteReferences,
  subscribeDownloadedNotes,
  subscribeLikedNotes,
  toggleBookmark,
} from '@/lib/engagement';
import { Subject, subscribeCurriculumProgress } from '@/lib/curriculumData';
import { deleteNoteCompletely } from '@/lib/storage';
import { confirmAction } from '@/components/ConfirmDialogProvider';
import { toast } from 'sonner';
import {
  getDeckDueStats,
  SM2Deck,
  subscribeUserFlashcardDecks,
} from '@/lib/spacedRepetition';
import { useMounted } from '@/hooks/useMounted';
import { GroupableNote } from '@/lib/noteUtils';
import { getLocalDaysRemaining, parseLocalDateString } from '@/lib/studyPlanUtils';

interface LibraryUserData {
  branch?: string;
  semester?: string;
}

interface LibraryNote extends GroupableNote {
  id: string;
  uploadedBy?: string;
  bookmarkedAt?: { seconds?: number } | string;
}

interface StudyPlanExam {
  id: string;
  subjectName?: string;
  subject?: string;
  title?: string;
  examDate?: string;
}

function LibraryContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const initialSemParam = searchParams.get('sem') || 'all';
  const initialSubjectParam = searchParams.get('subject') || 'all';

  // Core Page States
  const [userData, setUserData] = useState<LibraryUserData | null>(null);
  const [myNotes, setMyNotes] = useState<LibraryNote[]>([]);
  const [allNotes, setAllNotes] = useState<LibraryNote[]>([]);
  const [savedNotes, setSavedNotes] = useState<LibraryNote[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [weeklyFocusSessions, setWeeklyFocusSessions] = useState(0);
  const [upcomingExams, setUpcomingExams] = useState<
    Array<{ id: string; subject: string; date: string; daysLeft: number }>
  >([]);

  // Tabs and Loaders
  const [activeSubTab, setActiveSubTab] = useState<
    'uploaded' | 'browse' | 'saved' | 'liked' | 'downloaded'
  >(
    initialTabParam === 'browse'
      ? 'browse'
      : initialTabParam === 'saved'
      ? 'saved'
      : initialTabParam === 'liked'
      ? 'liked'
      : initialTabParam === 'downloaded'
      ? 'downloaded'
      : 'uploaded'
  );
  const [loadingUploaded, setLoadingUploaded] = useState(true);
  const [loadingAll, setLoadingAll] = useState(true);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [likedItems, setLikedItems] = useState<EngagedNoteSnapshot[]>([]);
  const [downloadedItems, setDownloadedItems] = useState<EngagedNoteSnapshot[]>([]);
  const [flashcardDecks, setFlashcardDecks] = useState<SM2Deck[]>([]);
  const [staleNoteIds, setStaleNoteIds] = useState<Set<string>>(new Set());

  const mounted = useMounted();
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  const studyStats = useMemo(() => {
    const completedSubjects = subjects.filter((s) => (s.progress || 0) >= 60).length;
    const totalSubjects = subjects.length || 1;
    const weeklyTarget = 10;
    return [
      {
        label: 'Subjects Mastered',
        value: completedSubjects,
        total: totalSubjects,
        icon: Award,
        color: 'bg-green-500',
      },
      {
        label: 'Weekly Focus Sessions',
        value: weeklyFocusSessions,
        total: weeklyTarget,
        icon: Target,
        color: 'bg-blue-500',
      },
    ];
  }, [subjects, weeklyFocusSessions]);

  // Cross-reference per-user liked & downloaded snapshots against live allNotes for real-time engagement counts
  const liveAllNotesMap = useMemo(() => {
    const map = new Map<string, LibraryNote>();
    allNotes.forEach((n) => map.set(n.id, n));
    return map;
  }, [allNotes]);

  const myNotesMap = useMemo(() => {
    const map = new Map<string, LibraryNote>();
    myNotes.forEach((n) => map.set(n.id, n));
    return map;
  }, [myNotes]);

  useEffect(() => {
    if (!user || loadingAll || loadingUploaded) return;
    const candidateIds = new Set<string>();
    [...savedNotes, ...likedItems, ...downloadedItems].forEach((item) => {
      if (!liveAllNotesMap.has(item.id) && !myNotesMap.has(item.id) && !staleNoteIds.has(item.id)) {
        candidateIds.add(item.id);
      }
    });
    if (candidateIds.size === 0) return;

    let active = true;
    void pruneMissingNoteReferences(user.uid, Array.from(candidateIds)).then((missing) => {
      if (active && missing.size > 0) {
        setStaleNoteIds((prev) => {
          const next = new Set(prev);
          missing.forEach((id) => next.add(id));
          return next;
        });
      }
    });
    return () => {
      active = false;
    };
  }, [user, loadingAll, loadingUploaded, savedNotes, likedItems, downloadedItems, liveAllNotesMap, myNotesMap, staleNoteIds]);

  const visibleSavedNotes = useMemo(
    () => savedNotes.filter((n) => !staleNoteIds.has(n.id)),
    [savedNotes, staleNoteIds]
  );

  const likedNotesList = useMemo(() => {
    return likedItems
      .filter((item) => !staleNoteIds.has(item.id))
      .map((item) => {
        const live = liveAllNotesMap.get(item.id) || myNotesMap.get(item.id);
        return live || ({ ...item, id: item.id } as LibraryNote);
      });
  }, [likedItems, liveAllNotesMap, myNotesMap, staleNoteIds]);

  const downloadedNotesList = useMemo(() => {
    return downloadedItems
      .filter((item) => !staleNoteIds.has(item.id))
      .map((item) => {
        const live = liveAllNotesMap.get(item.id) || myNotesMap.get(item.id);
        return live || ({ ...item, id: item.id } as LibraryNote);
      });
  }, [downloadedItems, liveAllNotesMap, myNotesMap, staleNoteIds]);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;

    let unsubCurriculum: (() => void) | undefined;
    let activeProfileKey = '';

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (userDoc) => {
        if (userDoc.exists()) {
          const data = userDoc.data() as LibraryUserData;
          setUserData(data);
          const branch = (data.branch || 'cse').toLowerCase();
          const semester = String(data.semester || '1');
          const nextKey = `${branch}_${semester}`;
          if (nextKey !== activeProfileKey) {
            activeProfileKey = nextKey;
            if (unsubCurriculum) unsubCurriculum();
            unsubCurriculum = subscribeCurriculumProgress(user.uid, branch, semester, setSubjects);
          }
        }
      },
      (err) => console.error('Error listening to user profile:', err)
    );

    // Student's own uploaded notes
    const uploadedQuery = query(collection(db, 'notes'), where('uploadedBy', '==', user.uid));
    const unsubscribeUploaded = onSnapshot(
      uploadedQuery,
      (snapshot) => {
        const notes = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<LibraryNote, 'id'>),
        }));
        setMyNotes(notes);
        setLoadingUploaded(false);
      },
      (err) => {
        console.error('Error loading uploaded notes:', err);
        setLoadingUploaded(false);
      }
    );

    // All published shared & semester-wise notes across cloud library
    const allQuery = query(collection(db, 'notes'), where('status', '==', 'published'));
    const unsubscribeAll = onSnapshot(
      allQuery,
      (snapshot) => {
        const notes = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<LibraryNote, 'id'>),
        }));
        setAllNotes(notes);
        setLoadingAll(false);
      },
      (err) => {
        console.error('Error loading all notes:', err);
        setLoadingAll(false);
      }
    );

    // Student's bookmarked saved notes
    const savedQuery = collection(db, 'users', user.uid, 'bookmarks');
    const unsubscribeSaved = onSnapshot(
      savedQuery,
      (snapshot) => {
        const notes = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<LibraryNote, 'id'>),
        }));
        setSavedNotes(notes);
        setLoadingSaved(false);
      },
      (err) => {
        console.error('Error loading saved bookmarks:', err);
        setLoadingSaved(false);
      }
    );

    // Student's weekly study sessions
    const activityQuery = collection(db, 'users', user.uid, 'activity');
    const unsubscribeActivity = onSnapshot(
      activityQuery,
      (snapshot) => {
        const weekAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
        let count = 0;
        snapshot.docs.forEach((d) => {
          const data = d.data() as {
            type?: string;
            mode?: string;
            timestamp?: { seconds?: number };
          };
          if (data.type === 'focus_session' && data.mode === 'study') {
            const tsMs = data.timestamp?.seconds ? data.timestamp.seconds * 1000 : Date.now();
            if (tsMs >= weekAgoMs) count++;
          }
        });
        setWeeklyFocusSessions(count);
      },
      (err) => console.error('Error loading weekly focus sessions:', err)
    );

    // Student's real-time study plans for Exam Timeline
    const plansQuery = collection(db, 'users', user.uid, 'studyPlans');
    const unsubscribePlans = onSnapshot(
      plansQuery,
      (snapshot) => {
        const computed = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudyPlanExam, 'id'>),
          }))
          .filter((plan) => Boolean(plan.examDate))
          .map((plan) => {
            const parsed = parseLocalDateString(plan.examDate);
            const daysLeft = getLocalDaysRemaining(plan.examDate);
            if (!parsed || daysLeft === null || daysLeft < 0) return null;
            return {
              id: plan.id,
              subject: plan.subjectName || plan.subject || plan.title || 'Scheduled Exam',
              date: parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
              daysLeft,
              timestamp: parsed.getTime(),
            };
          })
          .filter((exam): exam is NonNullable<typeof exam> => exam !== null)
          .sort((a, b) => {
            if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
            return a.subject.localeCompare(b.subject, undefined, { numeric: true, sensitivity: 'base' });
          })
          .map(({ id, subject, date, daysLeft }) => ({ id, subject, date, daysLeft }));
        setUpcomingExams(computed);
      },
      (err) => console.error('Error loading exam plans:', err)
    );

    const unsubscribeLiked = subscribeLikedNotes(user.uid, (_ids, items) => {
      setLikedItems(items || []);
    });

    const unsubscribeDownloaded = subscribeDownloadedNotes(user.uid, (_ids, items) => {
      setDownloadedItems(items);
    });

    const unsubscribeDecks = subscribeUserFlashcardDecks(user.uid, (decks) => {
      setFlashcardDecks(decks);
    });

    return () => {
      unsubUser();
      if (unsubCurriculum) unsubCurriculum();
      unsubscribeUploaded();
      unsubscribeAll();
      unsubscribeSaved();
      unsubscribeActivity();
      unsubscribePlans();
      unsubscribeLiked();
      unsubscribeDownloaded();
      unsubscribeDecks();
    };
  }, [user, mounted]);

  const handleDelete = async (note: LibraryNote) => {
    const ok = await confirmAction({
      title: 'Delete Note Permanently?',
      description: 'Are you sure you want to delete this note from the library? This will delete the raw file permanently.',
      confirmLabel: 'Delete Note',
      destructive: true,
    });
    if (ok) {
      try {
        await deleteNoteCompletely(note.id, note.filePath);
        toast.success('Note deleted from library.');
      } catch (error) {
        console.error('Error deleting note:', error);
        toast.error('Failed to delete note.');
      }
    }
  };

  const handleRemoveBookmark = async (noteId: string) => {
    if (!user) return;
    const ok = await confirmAction({
      title: 'Remove Bookmark?',
      description: 'Remove this note from your Saved Bookmarks?',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (ok) {
      try {
        await toggleBookmark(user.uid, noteId, {});
        toast.success('Bookmark removed.');
      } catch (error) {
        console.error('Error removing bookmark:', error);
        toast.error('Failed to remove bookmark.');
      }
    }
  };

  const deckByNoteId = useMemo(() => {
    const map = new Map<string, SM2Deck>();
    flashcardDecks.forEach((d) => {
      map.set(d.noteId || d.id, d);
    });
    return map;
  }, [flashcardDecks]);

  const getRecallAlert = (noteId: string, bookmarkedAt: LibraryNote['bookmarkedAt']) => {
    const sm2Deck = deckByNoteId.get(noteId);
    if (sm2Deck && sm2Deck.cards.length > 0) {
      const stats = getDeckDueStats(sm2Deck);
      if (stats.dueNow > 0) {
        return {
          text: `SM-2 Review Due · ${stats.dueNow}/${stats.total} cards ready (${stats.masteredCount} mastered).`,
          cta: 'Review Cards',
          color:
            'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C] font-medium text-xs py-2 px-3 border rounded-lg flex items-center justify-between gap-2 cursor-pointer',
          actionPath: `/dashboard/viewer?noteId=${noteId}&tab=flashcards`,
        };
      }
      return {
        text: `SM-2 Scheduled · Next review in ${stats.nextDueInDays || 1} day(s) (${stats.masteredCount}/${stats.total} mastered).`,
        cta: 'Open Deck',
        color:
          'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D] font-medium text-xs py-1.5 px-3 border rounded-lg w-fit',
        actionPath: `/dashboard/viewer?noteId=${noteId}&tab=flashcards`,
      };
    }

    if (!bookmarkedAt) return null;

    const date =
      typeof bookmarkedAt === 'object' && bookmarkedAt.seconds
        ? new Date(bookmarkedAt.seconds * 1000)
        : new Date(bookmarkedAt as string);
    const diffTime = Math.abs(new Date().getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 7) {
      return {
        text: `Active recall due · Bookmarked ${diffDays} days ago. Start SM-2 flashcards.`,
        cta: 'Start SM-2',
        color:
          'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C] font-medium text-xs py-2 px-3 border rounded-lg flex items-center justify-between gap-2 cursor-pointer',
        actionPath: `/dashboard/viewer?noteId=${noteId}&tab=flashcards`,
      };
    } else if (diffDays >= 3) {
      return {
        text: `Bookmarked ${diffDays} days ago · Ready for SM-2 spaced repetition.`,
        cta: 'Start SM-2',
        color:
          'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309] font-medium text-xs py-2 px-3 border rounded-lg flex items-center justify-between gap-2 cursor-pointer',
        actionPath: `/dashboard/viewer?noteId=${noteId}&tab=flashcards`,
      };
    }
    return {
      text: `Recall scheduled · SM-2 prompt activates in ${3 - diffDays > 0 ? 3 - diffDays : 1} day(s).`,
      cta: 'Preview',
      color:
        'bg-[#FBFBF9] border-[#E5E5DF] text-[#575752] font-medium text-xs py-1.5 px-3 border rounded-lg w-fit',
      actionPath: `/dashboard/viewer?noteId=${noteId}&tab=flashcards`,
    };
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F6F6F3] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#141413]" size={32} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full space-y-6">
        <header className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-5 border-b border-[#E5E5DF]">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Repository &amp; Progress
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">My Library</h1>
            <p className="text-sm text-[#575752]">
              Manage uploaded course files, browse semester-wise notes, and review upcoming exams.
            </p>
          </div>
          <Button
            onClick={() => setIsUploadModalOpen(true)}
            className="bg-[#141413] text-white rounded-lg px-4 h-10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#272725] cursor-pointer"
          >
            <Plus size={15} />
            Upload Note
          </Button>
        </header>

        {/* Study Progress Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-[#E5E5DF]">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[#8A8A83] mb-5 flex items-center gap-2">
              <TrendingUp size={14} className="text-[#1D4ED8]" />
              Study Progress
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {studyStats.map((stat) => (
                <div key={stat.label} className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-[#575752]">{stat.label}</span>
                    <span className="font-semibold text-[#141413] tabular-nums">
                      {stat.value}/{stat.total}
                    </span>
                  </div>
                  <div className="h-2 bg-[#F1F1EC] rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, (stat.value / Math.max(1, stat.total)) * 100)}%` }}
                      className={`h-full ${stat.color} rounded-full`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#141413] p-6 rounded-xl text-white flex flex-col justify-between">
            <h2 className="text-xs font-mono uppercase tracking-wider text-[#A1A1AA] mb-4 flex items-center gap-2">
              <Calendar size={14} className="text-[#93C5FD]" />
              Exam Timeline
            </h2>
            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
              {upcomingExams.length > 0 ? (
                upcomingExams.map((exam) => (
                  <div
                    key={exam.id}
                    className="flex justify-between items-center bg-white/[0.06] px-3.5 py-2.5 rounded-lg border border-white/10"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-[11px] font-mono text-[#A1A1AA]">{exam.date}</p>
                      <p className="font-semibold text-xs truncate">{exam.subject}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-bold leading-none tabular-nums">{exam.daysLeft}</p>
                      <p className="text-[10px] font-mono text-[#A1A1AA] mt-0.5">DAYS</p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="bg-white/[0.05] p-3.5 rounded-lg border border-white/10 space-y-2">
                  <p className="text-xs text-[#D4D4D8]">No upcoming exams scheduled.</p>
                  <button
                    onClick={() => router.push('/dashboard/planner')}
                    className="text-xs font-semibold text-[#93C5FD] hover:underline text-left cursor-pointer"
                  >
                    Schedule in Study Planner →
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Clean Underline Tabs */}
        <div className="flex gap-6 overflow-x-auto border-b border-[#E5E5DF] scrollbar-none">
          <button
            onClick={() => setActiveSubTab('uploaded')}
            className={`pb-3 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'uploaded' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
            }`}
          >
            Uploaded Library ({myNotes.length})
            {activeSubTab === 'uploaded' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('browse')}
            className={`pb-3 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'browse' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
            }`}
          >
            All Semester Notes ({allNotes.length})
            {activeSubTab === 'browse' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('saved')}
            className={`pb-3 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'saved' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
            }`}
          >
            Saved Bookmarks ({visibleSavedNotes.length})
            {activeSubTab === 'saved' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('liked')}
            className={`pb-3 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'liked' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
            }`}
          >
            Liked Notes ({likedNotesList.length})
            {activeSubTab === 'liked' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('downloaded')}
            className={`pb-3 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'downloaded' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
            }`}
          >
            Downloaded ({downloadedNotesList.length})
            {activeSubTab === 'downloaded' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
            )}
          </button>
        </div>

        {/* Dynamic Lists Display */}
        <div className="pb-16">
          <AnimatePresence mode="wait">
            {/* TAB 1: UPLOADED NOTES (ARRANGED BY SEMESTER -> SUBJECT) */}
            {activeSubTab === 'uploaded' && (
              <motion.div
                key="uploaded-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                {loadingUploaded ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : (
                  <SemesterSubjectNotesGrid
                    notes={myNotes}
                    currentUserId={user.uid}
                    initialSemester={initialSemParam}
                    initialSubject={initialSubjectParam}
                    onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                    onBookmark={(note) => {
                      void toggleBookmark(user.uid, note.id, { ...note });
                    }}
                    onDelete={(note) => void handleDelete(note)}
                    emptyMessage="No notes uploaded yet. Upload your notes to arrange them by Semester & Subject."
                  />
                )}
              </motion.div>
            )}

            {/* TAB 2: ALL SEMESTER NOTES (ARRANGED BY SEMESTER -> SUBJECT) */}
            {activeSubTab === 'browse' && (
              <motion.div
                key="browse-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                {loadingAll ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : (
                  <SemesterSubjectNotesGrid
                    notes={allNotes}
                    currentUserId={user.uid}
                    initialSemester={initialSemParam}
                    initialSubject={initialSubjectParam}
                    onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                    onBookmark={(note) => {
                      void toggleBookmark(user.uid, note.id, { ...note });
                    }}
                    onDelete={(note) => void handleDelete(note)}
                    emptyMessage="No notes published for this semester or subject yet."
                  />
                )}
              </motion.div>
            )}

            {/* TAB 3: SAVED BOOKMARKS WITH ACTIVE RECALL */}
            {activeSubTab === 'saved' && (
              <motion.div
                key="saved-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {loadingSaved ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : visibleSavedNotes.length > 0 ? (
                  visibleSavedNotes.map((note) => {
                    const alertData = getRecallAlert(note.id, note.bookmarkedAt);
                    const isDueAlert = alertData && alertData.color.includes('cursor-pointer');
                    return (
                      <motion.div
                        layout
                        key={note.id}
                        className="bg-white p-5 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col gap-4 group hover:border-violet-300 hover:shadow-md transition-all text-left"
                      >
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-5">
                            <div className="w-14 h-14 bg-violet-50 text-violet-500 rounded-2xl flex items-center justify-center border border-violet-100 shrink-0">
                              <Bookmark size={24} fill="currentColor" />
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-[#1E293B] group-hover:text-violet-600 transition-colors">
                                {note.title}
                              </h3>
                              <div className="flex items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                                <span>{note.subject || 'General'}</span>
                                {note.semester && (
                                  <>
                                    <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                    <span>Sem {note.semester}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-center">
                            <button
                              onClick={() => router.push(`/dashboard/viewer?noteId=${note.id}`)}
                              className="h-10 px-4 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                            >
                              <ExternalLink size={14} /> View Note
                            </button>
                            <button
                              onClick={() => void handleRemoveBookmark(note.id)}
                              className="p-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                              title="Remove Bookmark"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </div>

                        {alertData && (
                          <div className="pt-2 border-t border-slate-50 flex items-center">
                            {isDueAlert ? (
                              <div
                                onClick={() => router.push(alertData.actionPath)}
                                className={alertData.color}
                              >
                                <span>{alertData.text}</span>
                                <span className="flex items-center gap-0.5 bg-white/40 px-2 py-1 rounded-lg uppercase text-[8px] font-black tracking-widest shrink-0">
                                  {alertData.cta} <ChevronRight size={10} />
                                </span>
                              </div>
                            ) : (
                              <div className={alertData.color}>{alertData.text}</div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    );
                  })
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <Bookmark size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No saved notes yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">
                        Bookmark uploaded files from For You or All Semester Notes to add them here.
                      </p>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 4: LIKED NOTES (ARRANGED BY SEMESTER -> SUBJECT) */}
            {activeSubTab === 'liked' && (
              <motion.div
                key="liked-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                <SemesterSubjectNotesGrid
                  notes={likedNotesList}
                  currentUserId={user.uid}
                  onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                  onBookmark={(note) => {
                    void toggleBookmark(user.uid, note.id, { ...note });
                  }}
                  emptyMessage="No liked notes yet. Like helpful notes in All Semester Notes to sync them across all your devices."
                />
              </motion.div>
            )}

            {/* TAB 5: DOWNLOADED NOTES (ARRANGED BY SEMESTER -> SUBJECT) */}
            {activeSubTab === 'downloaded' && (
              <motion.div
                key="downloaded-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                <SemesterSubjectNotesGrid
                  notes={downloadedNotesList}
                  currentUserId={user.uid}
                  onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                  onBookmark={(note) => {
                    void toggleBookmark(user.uid, note.id, { ...note });
                  }}
                  emptyMessage="No downloaded notes yet. Any note you download appears here automatically arranged by Semester & Subject."
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <UploadNoteModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        user={user}
        userData={userData}
        onUploadSuccess={() => {}}
      />
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
          <Loader2 className="animate-spin text-[#1E293B]" size={40} />
        </div>
      }
    >
      <LibraryContent />
    </Suspense>
  );
}
