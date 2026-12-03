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
  FileText,
  ExternalLink,
  Trash2,
  Folder,
  Bookmark,
  Target,
  Calendar,
  Award,
  ChevronRight,
  Eye,
  ThumbsUp,
  Download,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import UploadNoteModal from '@/components/UploadNoteModal';
import Sidebar from '@/components/Sidebar';
import SemesterSubjectNotesGrid from '@/components/SemesterSubjectNotesGrid';
import {
  EngagedNoteSnapshot,
  incrementDownload,
  incrementView,
  subscribeDownloadedNotes,
  subscribeLikedNotes,
  toggleBookmark,
  toggleLike,
} from '@/lib/engagement';
import { Subject, subscribeCurriculumProgress } from '@/lib/curriculumData';
import { deleteNoteCompletely } from '@/lib/storage';
import { useMounted } from '@/hooks/useMounted';
import { GroupableNote, openSafeExternalUrl } from '@/lib/noteUtils';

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
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likedItems, setLikedItems] = useState<EngagedNoteSnapshot[]>([]);
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [downloadedItems, setDownloadedItems] = useState<EngagedNoteSnapshot[]>([]);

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

  const likedNotesList = useMemo(() => {
    return likedItems.map((item) => {
      const live = liveAllNotesMap.get(item.id);
      return live || ({ ...item, id: item.id } as LibraryNote);
    });
  }, [likedItems, liveAllNotesMap]);

  const downloadedNotesList = useMemo(() => {
    return downloadedItems.map((item) => {
      const live = liveAllNotesMap.get(item.id);
      return live || ({ ...item, id: item.id } as LibraryNote);
    });
  }, [downloadedItems, liveAllNotesMap]);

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

    // All shared & semester-wise notes across cloud library
    const allQuery = collection(db, 'notes');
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
        const now = Date.now();
        const computed = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudyPlanExam, 'id'>),
          }))
          .filter((plan) => Boolean(plan.examDate))
          .map((plan) => {
            const parsed = new Date(plan.examDate as string);
            const diffMs = parsed.getTime() - now;
            const daysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
            return {
              id: plan.id,
              subject: plan.subjectName || plan.subject || plan.title || 'Scheduled Exam',
              date: Number.isNaN(parsed.getTime())
                ? String(plan.examDate)
                : parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
              daysLeft,
              timestamp: parsed.getTime(),
            };
          })
          .filter((exam) => !Number.isNaN(exam.timestamp) && exam.timestamp >= now - 86400000)
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(0, 3)
          .map(({ id, subject, date, daysLeft }) => ({ id, subject, date, daysLeft }));
        setUpcomingExams(computed);
      },
      (err) => console.error('Error loading exam plans:', err)
    );

    const unsubscribeLiked = subscribeLikedNotes(user.uid, (ids, items) => {
      setLikedIds(ids);
      setLikedItems(items || []);
    });

    const unsubscribeDownloaded = subscribeDownloadedNotes(user.uid, (ids, items) => {
      setDownloadedIds(ids);
      setDownloadedItems(items);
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
    };
  }, [user, mounted]);

  const handleDelete = async (note: LibraryNote) => {
    if (
      window.confirm(
        'Are you sure you want to delete this note from the library? This will delete the raw file permanently.'
      )
    ) {
      try {
        await deleteNoteCompletely(note.id, note.filePath);
      } catch (error) {
        console.error('Error deleting note:', error);
      }
    }
  };

  const handleRemoveBookmark = async (noteId: string) => {
    if (user && window.confirm('Remove this note from your Saved Bookmarks?')) {
      try {
        await toggleBookmark(user.uid, noteId, {});
      } catch (error) {
        console.error('Error removing bookmark:', error);
      }
    }
  };

  const getRecallAlert = (bookmarkedAt: LibraryNote['bookmarkedAt']) => {
    if (!bookmarkedAt) return null;

    const date =
      typeof bookmarkedAt === 'object' && bookmarkedAt.seconds
        ? new Date(bookmarkedAt.seconds * 1000)
        : new Date(bookmarkedAt as string);
    const diffTime = Math.abs(new Date().getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 7) {
      return {
        text: `🧠 Active Recall Alert! Bookmarked ${diffDays} days ago. Time to test your long-term retention!`,
        color:
          'bg-rose-50 border-rose-100 hover:bg-rose-100/30 text-rose-700 font-bold tracking-tight text-[11px] py-2 px-3 border rounded-xl flex items-center justify-between gap-2 shadow-sm animate-pulse cursor-pointer',
      };
    } else if (diffDays >= 3) {
      return {
        text: `⏰ You bookmarked this ${diffDays} days ago. Tap to take a quick 2-minute revision quiz!`,
        color:
          'bg-amber-50 border-amber-100 hover:bg-amber-100/30 text-amber-700 font-bold tracking-tight text-[11px] py-2 px-3 border rounded-xl flex items-center justify-between gap-2 shadow-sm cursor-pointer',
      };
    }
    return {
      text: `✨ Smart recall queue scheduled. Next practice prompt activates in ${3 - diffDays > 0 ? 3 - diffDays : 1} days.`,
      color:
        'bg-indigo-50/50 border-indigo-50 text-indigo-600 font-bold text-[10px] py-1.5 px-3 border rounded-xl w-fit',
    };
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-5xl mx-auto h-screen overflow-y-auto">
        <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 lg:mb-10">
          <div>
            <h1 className="text-3xl font-black text-[#1E293B]">My Library</h1>
            <p className="text-[#64748B] font-medium mt-1">
              Manage uploaded course files, browse semester-wise subject sections, and smart bookmarks
            </p>
          </div>
          <Button
            onClick={() => setIsUploadModalOpen(true)}
            className="bg-[#1E293B] text-white rounded-xl px-6 h-12 font-bold flex items-center gap-2 hover:bg-black shadow-lg transition-all cursor-pointer"
          >
            <Plus size={20} />
            Upload Note
          </Button>
        </header>

        {/* Study Progress Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
          <div className="lg:col-span-2 bg-white p-6 lg:p-8 rounded-3xl border border-[#F1F5F9] shadow-sm">
            <h2 className="text-sm font-black uppercase text-slate-400 tracking-widest mb-6 flex items-center gap-2">
              <TrendingUp size={16} className="text-blue-500" />
              Study Progress
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 lg:gap-8">
              {studyStats.map((stat) => (
                <div key={stat.label}>
                  <div className="flex justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">{stat.label}</span>
                    <span className="text-xs font-black text-slate-900">
                      {stat.value}/{stat.total}
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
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

          <div className="bg-[#1E293B] p-6 lg:p-8 rounded-3xl shadow-xl text-white relative overflow-hidden flex flex-col justify-center">
            <div className="absolute -right-4 -top-4 w-24 h-24 bg-white/10 rounded-full blur-2xl" />
            <h2 className="text-xs font-black uppercase text-white/55 tracking-widest mb-6 flex items-center gap-2">
              <Calendar size={16} className="text-blue-400" />
              Exam Timeline
            </h2>
            <div className="space-y-3">
              {upcomingExams.length > 0 ? (
                upcomingExams.map((exam) => (
                  <div
                    key={exam.id}
                    className="flex justify-between items-center bg-white/5 p-3 rounded-xl border border-white/5"
                  >
                    <div>
                      <p className="text-[10px] font-bold text-white/50 uppercase">{exam.date}</p>
                      <p className="font-bold text-xs">{exam.subject}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-black leading-none">{exam.daysLeft}</p>
                      <p className="text-[8px] font-black text-white/30 uppercase tracking-widest mt-0.5">Days</p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="bg-white/5 p-4 rounded-xl border border-white/10 flex flex-col gap-2">
                  <p className="text-xs text-white/70 font-medium">No upcoming exams scheduled yet.</p>
                  <button
                    onClick={() => router.push('/dashboard/planner')}
                    className="text-xs font-bold text-blue-300 hover:text-blue-200 text-left cursor-pointer"
                  >
                    Schedule exam in Study Planner →
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Tab Selection panel */}
        <div className="flex gap-6 overflow-x-auto border-b border-slate-200 mb-6 shrink-0">
          <button
            onClick={() => setActiveSubTab('uploaded')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'uploaded' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            📂 Uploaded Library ({myNotes.length})
            {activeSubTab === 'uploaded' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('browse')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'browse' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            🌐 All Semester Notes ({allNotes.length})
            {activeSubTab === 'browse' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('saved')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'saved' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            🔖 Saved Bookmarks ({savedNotes.length})
            {activeSubTab === 'saved' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('liked')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'liked' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            👍 Liked Notes ({likedNotesList.length})
            {activeSubTab === 'liked' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('downloaded')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'downloaded' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            ⬇️ Downloaded ({downloadedNotesList.length})
            {activeSubTab === 'downloaded' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
        </div>

        {/* Dynamic Lists Display */}
        <div className="pb-16">
          <AnimatePresence mode="wait">
            {/* TAB 1: UPLOADED NOTES */}
            {activeSubTab === 'uploaded' && (
              <motion.div
                key="uploaded-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {loadingUploaded ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : myNotes.length > 0 ? (
                  myNotes.map((note) => (
                    <motion.div
                      layout
                      key={note.id}
                      className="bg-white p-4 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 group hover:border-indigo-300 hover:shadow-md transition-all"
                    >
                      <div className="flex items-center gap-5">
                        <div className="w-14 h-14 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center group-hover:bg-indigo-50 group-hover:text-indigo-600 transition-all shadow-inner border border-slate-100">
                          <FileText size={24} />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-[#1E293B] group-hover:text-indigo-600 transition-colors">
                            {note.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                            <span>{note.subject}</span>
                            <span className="w-1 h-1 bg-slate-300 rounded-full" />
                            <span>Sem {note.semester}</span>
                            {note.category && (
                              <>
                                <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                <span className="text-indigo-600">{note.category}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-4 mt-1.5 text-[11px] font-bold text-slate-500">
                            <span className="inline-flex items-center gap-1"><Eye size={12} className="text-slate-400" /> {note.views || 0}</span>
                            <span className="inline-flex items-center gap-1"><ThumbsUp size={12} className={likedIds.has(note.id) ? 'text-indigo-600' : 'text-slate-400'} /> {note.likes || 0}</span>
                            <span className="inline-flex items-center gap-1 text-blue-600"><Download size={12} /> {note.downloads || 0}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => void toggleLike(note.id, user.uid, { ...note })}
                          className={`p-3 rounded-xl transition-all border cursor-pointer shadow-sm ${
                            likedIds.has(note.id)
                              ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                              : 'bg-slate-50 text-slate-600 hover:bg-rose-50 hover:text-rose-600 border-slate-100'
                          }`}
                          title="Like Note"
                        >
                          <ThumbsUp size={18} />
                        </button>
                        <button
                          onClick={() => {
                            void incrementDownload(note.id, user.uid, { ...note });
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className={`p-3 rounded-xl transition-all border cursor-pointer shadow-sm ${
                            downloadedIds.has(note.id)
                              ? 'bg-blue-50 text-blue-600 border-blue-200'
                              : 'bg-slate-50 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 border-slate-100'
                          }`}
                          title="Download Note"
                        >
                          <Download size={18} />
                        </button>
                        <button
                          onClick={() => {
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className="p-3 bg-slate-50 text-slate-600 rounded-xl hover:bg-indigo-50 hover:text-indigo-600 transition-all border border-slate-100 cursor-pointer shadow-sm"
                          title="Open Note Resource"
                        >
                          <ExternalLink size={18} />
                        </button>
                        <button
                          onClick={() => void handleDelete(note)}
                          className="p-3 bg-slate-50 text-slate-600 rounded-xl hover:bg-rose-50 hover:text-rose-600 transition-all border border-slate-100 cursor-pointer shadow-sm"
                          title="Delete Note"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <Folder size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No notes uploaded yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">
                        Upload your syllabus or study files to begin AI processing.
                      </p>
                    </div>
                  </div>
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
                ) : savedNotes.length > 0 ? (
                  savedNotes.map((note) => {
                    const alertData = getRecallAlert(note.bookmarkedAt);
                    const isTimeAlert = alertData && !alertData.color.includes('indigo');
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
                              onClick={() => openSafeExternalUrl(note.url)}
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
                            {isTimeAlert ? (
                              <div
                                onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=quiz&noteId=${note.id}`)}
                                className={alertData.color}
                              >
                                <span>{alertData.text}</span>
                                <span className="flex items-center gap-0.5 bg-white/40 px-2 py-1 rounded-lg uppercase text-[8px] font-black tracking-widest shrink-0">
                                  Take Quiz <ChevronRight size={10} />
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

            {/* TAB 4: LIKED NOTES */}
            {activeSubTab === 'liked' && (
              <motion.div
                key="liked-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {likedNotesList.length > 0 ? (
                  likedNotesList.map((note) => (
                    <motion.div
                      layout
                      key={note.id}
                      className="bg-white p-4 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-indigo-300 transition-all"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center border border-indigo-100 shrink-0">
                          <ThumbsUp size={20} />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-[#1E293B]">{note.title || 'Untitled Note'}</h3>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                            <span>{note.subject || 'General'}</span>
                            {note.semester && (
                              <>
                                <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                <span>Sem {note.semester}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-4 mt-1.5 text-[11px] font-bold text-slate-500">
                            <span className="inline-flex items-center gap-1"><Eye size={12} className="text-slate-400" /> {note.views || 0}</span>
                            <span className="inline-flex items-center gap-1 text-indigo-600"><ThumbsUp size={12} /> {note.likes || 0}</span>
                            <span className="inline-flex items-center gap-1 text-blue-600"><Download size={12} /> {note.downloads || 0}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <button
                          onClick={() => void toggleLike(note.id, user.uid, { ...note })}
                          className="h-10 px-3 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200 text-xs font-bold cursor-pointer hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all"
                        >
                          Unlike
                        </button>
                        <button
                          onClick={() => {
                            void incrementDownload(note.id, user.uid, { ...note });
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className="h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download size={14} /> Download
                        </button>
                        <button
                          onClick={() => {
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className="h-10 px-4 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink size={14} /> Open
                        </button>
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <ThumbsUp size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No liked notes yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">
                        Like helpful notes in All Semester Notes to sync them across all your devices.
                      </p>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 5: DOWNLOADED NOTES */}
            {activeSubTab === 'downloaded' && (
              <motion.div
                key="downloaded-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {downloadedNotesList.length > 0 ? (
                  downloadedNotesList.map((note) => (
                    <motion.div
                      layout
                      key={note.id}
                      className="bg-white p-4 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-blue-300 transition-all"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center border border-blue-100 shrink-0">
                          <Download size={20} />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-[#1E293B]">{note.title || 'Untitled Note'}</h3>
                          <div className="flex flex-wrap items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                            <span>{note.subject || 'General'}</span>
                            {note.semester && (
                              <>
                                <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                <span>Sem {note.semester}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-4 mt-1.5 text-[11px] font-bold text-slate-500">
                            <span className="inline-flex items-center gap-1"><Eye size={12} className="text-slate-400" /> {note.views || 0}</span>
                            <span className="inline-flex items-center gap-1"><ThumbsUp size={12} className={likedIds.has(note.id) ? 'text-indigo-600' : 'text-slate-400'} /> {note.likes || 0}</span>
                            <span className="inline-flex items-center gap-1 text-blue-600"><Download size={12} /> {note.downloads || 0}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <button
                          onClick={() => void toggleLike(note.id, user.uid, { ...note })}
                          className={`h-10 px-3 rounded-xl border text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                            likedIds.has(note.id)
                              ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                              : 'bg-white text-slate-600 border-slate-200 hover:text-indigo-600'
                          }`}
                        >
                          <ThumbsUp size={14} /> {likedIds.has(note.id) ? 'Liked' : 'Like'}
                        </button>
                        <button
                          onClick={() => {
                            void incrementDownload(note.id, user.uid, { ...note });
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className="h-10 px-3 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-blue-700 hover:bg-blue-100 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download size={14} /> Re-download
                        </button>
                        <button
                          onClick={() => {
                            void incrementView(note.id);
                            openSafeExternalUrl(note.url);
                          }}
                          className="h-10 px-4 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink size={14} /> Open
                        </button>
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <Download size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No downloaded notes yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">
                        Any note you download appears here automatically across all your devices.
                      </p>
                    </div>
                  </div>
                )}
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
