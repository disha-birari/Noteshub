"use client";

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Plus, 
  Search, 
  X,
  FileText, 
  Sparkles,
  ThumbsUp, 
  Eye, 
  Download, 
  Star,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Award,
  Flame,
  Zap,
  BarChart2,
  BookOpen,
  HelpCircle,
  TrendingUp,
  Activity,
  AlertTriangle,
  ShieldAlert,
  Layers
} from 'lucide-react';
import { toast } from 'sonner';
import { detectPanicModeCandidate, PanicPlanInput } from '@/lib/panicMode';
import {
  getDeckExamPeakInfo,
  SM2Deck,
  subscribeUserFlashcardDecks,
} from '@/lib/spacedRepetition';

import { Button } from '@/components/ui/button';
import Sidebar from '@/components/Sidebar';
import { confirmAction } from '@/components/ConfirmDialogProvider';
import StudyAnalyticsCharts, { AnalyticsActivityRecord } from '@/components/StudyAnalyticsCharts';
import UploadNoteModal from '@/components/UploadNoteModal';
import SemesterSubjectNotesGrid from '@/components/SemesterSubjectNotesGrid';
import { db } from '@/lib/firebase';
import { doc, collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { incrementView, subscribeLikedNotes, toggleLike, toggleBookmark } from '@/lib/engagement';
import {
  matchesStructuredNoteSearch,
  matchesSubjectSearch,
} from '@/lib/noteUtils';
import { openProtectedNote } from '@/lib/storage';
import {
  buildNoteshubPerformanceSignals,
  generateRecoveryPlanForSubject,
  predictAllSubjectsReadiness,
  predictStudentPerformance,
} from '@/lib/performancePredictor';
import { 
  addCustomSubjectToCurriculum,
  subscribeCurriculumProgress,
  subscribeStudyStats,
  cacheUserProfile, 
  Subject, 
  resetCurriculumProgress,
  updateUnitProgress
} from '@/lib/curriculumData';

interface UserProfileData {
  branch?: string;
  semester?: string;
  year?: string;
  university?: string;
  onboardingCompleted?: boolean;
}

interface DashboardNote {
  id: string;
  title?: string;
  subject?: string;
  branch?: string;
  url?: string;
  semester?: string;
  year?: string;
  category?: string;
  university?: string;
  fileName?: string;
  likes?: number;
  downloads?: number;
  views?: number;
  qualityScore?: number;
  createdAt?: { seconds: number };
  recommendationScore?: number;
}

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  // Profile and default data states
  const [userData, setUserData] = useState<UserProfileData | null>(null);
  const [notes, setNotes] = useState<DashboardNote[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  const mounted = useMounted();
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  // Tab View State: 'tracker' for curriculum, 'library' for original notes discovery
  const [activeView, setActiveView] = useState<'tracker' | 'library'>('tracker');

  // Syllabus tracker states
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [focusMinutes14d, setFocusMinutes14d] = useState(0);
  const [focusSessions14d, setFocusSessions14d] = useState(0);
  const [recentActivities, setRecentActivities] = useState<AnalyticsActivityRecord[]>([]);
  const [studyPlans, setStudyPlans] = useState<PanicPlanInput[]>([]);
  const [flashcardDecks, setFlashcardDecks] = useState<SM2Deck[]>([]);
  const [generatingRecovery, setGeneratingRecovery] = useState(false);
  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCode, setNewSubjectCode] = useState('');
  const [addingSubject, setAddingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState('');
  const [streak, setStreak] = useState<number>(0);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    return subscribeLikedNotes(user.uid, (ids) => setLikedIds(ids));
  }, [user]);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user) return;

    let unsubNotes: (() => void) | undefined;
    let unsubCurriculum: (() => void) | undefined;
    let activeKey = '';

    const unsubStats = subscribeStudyStats(user.uid, (stats) => {
      setStreak(stats.streak || 0);
    });

    const focusQ = query(
      collection(db, 'users', user.uid, 'activity'),
      orderBy('timestamp', 'desc'),
      limit(60)
    );
    const unsubFocus = onSnapshot(focusQ, (snap) => {
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      let totalMins = 0;
      let count = 0;
      const items: AnalyticsActivityRecord[] = [];
      snap.docs.forEach((d) => {
        const data = d.data() as Omit<AnalyticsActivityRecord, 'id'>;
        items.push({ id: d.id, ...data });
        if (data.type !== 'focus_session' || (data.mode || 'study') !== 'study') return;
        const tsMs = data.timestamp?.seconds ? data.timestamp.seconds * 1000 : Date.now();
        if (tsMs >= cutoff) {
          totalMins += Number(data.durationMinutes || 25);
          count += 1;
        }
      });
      setRecentActivities(items);
      setFocusMinutes14d(totalMins);
      setFocusSessions14d(count);
    });

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (userDoc) => {
        if (!userDoc.exists()) {
          router.push('/questionnaire');
          return;
        }

        const data = userDoc.data() as UserProfileData;
        setUserData(data);

        if (!data.onboardingCompleted) {
          router.push('/questionnaire');
          return;
        }

        const branchLower = (data.branch || 'cse').toLowerCase();
        const semesterStr = String(data.semester || '1');
        const yearStr = String(data.year || '1');
        const nextKey = `${branchLower}_${semesterStr}_${yearStr}`;

        cacheUserProfile(user.uid, branchLower, semesterStr);

        if (nextKey !== activeKey) {
          activeKey = nextKey;

          if (unsubCurriculum) unsubCurriculum();
          unsubCurriculum = subscribeCurriculumProgress(
            user.uid,
            branchLower,
            semesterStr,
            setSubjects
          );

          if (unsubNotes) unsubNotes();
          const notesRef = query(collection(db, 'notes'), where('status', '==', 'published'));
          unsubNotes = onSnapshot(notesRef, (snapshot) => {
            const allNotes = snapshot.docs.map((docSnap) => ({
              id: docSnap.id,
              ...(docSnap.data() as Omit<DashboardNote, 'id'>),
            }));

            const scoredNotes = allNotes.map((note) => {
              let score = 0;
              const nb = (note.branch || 'general').toLowerCase();
              if (nb === branchLower || nb === 'all') score += 200;
              if (note.semester?.toString() === semesterStr) score += 100;
              if (note.year?.toString() === yearStr) score += 50;
              score += (note.likes || 0) * 5;
              score += (note.downloads || 0) * 10;
              score += (note.views || 0) * 1;
              score += (note.qualityScore || 5) * 2;
              return { ...note, recommendationScore: score };
            });

            scoredNotes.sort((a, b) => (b.recommendationScore || 0) - (a.recommendationScore || 0));
            setNotes(scoredNotes);
          });
        }
      },
      (error) => {
        console.error("Error setting up live dashboard listener:", error);
      }
    );

    const unsubPlans = onSnapshot(
      collection(db, 'users', user.uid, 'studyPlans'),
      (snap) => {
        setStudyPlans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PanicPlanInput, 'id'>) })));
      },
      () => {}
    );
    const unsubDecks = subscribeUserFlashcardDecks(user.uid, (decks) => {
      setFlashcardDecks(decks);
    });

    return () => {
      unsubUser();
      unsubStats();
      unsubFocus();
      unsubPlans();
      unsubDecks();
      if (unsubCurriculum) unsubCurriculum();
      if (unsubNotes) unsubNotes();
    };
  }, [user, router]);

  // Handle unit note review trigger
  const handleReviewNotes = async (subjectId: string, unitId: string, subjectName: string) => {
    if (!user || !userData) return;
    const normBranch = (userData.branch || 'cse').toLowerCase();
    const normSem = userData.semester || '1';

    const updatedList = await updateUnitProgress(user.uid, normBranch, normSem, subjectId, unitId, 'notes');
    setSubjects(updatedList);

    router.push(`/dashboard/library?tab=browse&sem=${normSem}&subject=${encodeURIComponent(subjectName)}`);
  };

  // Prevent hydration mismatch and wait for auth
  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-[#1E293B] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Calculate live overall stats from curriculum database
  let totalQuizzes = 0;
  let blueprintsCount = 0;
  let totalUnitsWithQuizzes = 0;
  let sumQuizScores = 0;
  let sumSubjectProgress = 0;

  subjects.forEach(subj => {
    sumSubjectProgress += subj.progress || 0;
    subj.units.forEach(unit => {
      totalQuizzes += unit.quizzesTaken || 0;
      blueprintsCount += unit.blueprintsGenerated || 0;
      if (unit.quizzesTaken > 0) {
        totalUnitsWithQuizzes++;
        sumQuizScores += unit.bestQuizScore || 0;
      }
    });
  });

  const overallPrepScore = subjects.length > 0 ? Math.round(sumSubjectProgress / subjects.length) : 0;
  const avgQuizScore = totalUnitsWithQuizzes > 0 ? (sumQuizScores / totalUnitsWithQuizzes).toFixed(1) : "0.0";

  const readinessTelemetry = {
    focusMinutesLast14Days: focusMinutes14d,
    focusSessionsLast14Days: focusSessions14d,
    streak,
    subjects,
    overallAvgQuizOutOf5: Number(avgQuizScore) || 0,
    overallPrepScore,
  };
  const overallReadiness = predictStudentPerformance(
    buildNoteshubPerformanceSignals(readinessTelemetry)
  );
  const atRiskSubjects = predictAllSubjectsReadiness(readinessTelemetry).filter((s) => s.isAtRisk);

  const handleQuickRecoveryPlan = async () => {
    if (!user || atRiskSubjects.length === 0 || generatingRecovery) return;
    setGeneratingRecovery(true);
    try {
      const target = atRiskSubjects[0];
      const res = await generateRecoveryPlanForSubject({
        userId: user.uid,
        branch: (userData?.branch || 'cse').toLowerCase(),
        semester: String(userData?.semester || '1'),
        subjectPrediction: target,
        daysRemaining: 10,
      });
      toast.success(`Recovery plan "${res.subjectLabel}" saved in Study Planner!`);
      router.push('/dashboard/planner');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create recovery plan.');
    } finally {
      setGeneratingRecovery(false);
    }
  };

  const handleResetProgress = async () => {
    const ok = await confirmAction({
      title: 'Reset Curriculum Progress?',
      description: 'Are you sure you want to reset your curriculum progress? This will clear all confidence meters.',
      confirmLabel: 'Reset Progress',
      destructive: true,
    });
    if (ok) {
      const resetList = await resetCurriculumProgress(user.uid, userData?.branch || 'cse', userData?.semester || '1');
      setSubjects(resetList);
      toast.success('Curriculum progress reset.');
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newSubjectName.trim() || addingSubject) return;
    setSubjectError('');
    setAddingSubject(true);
    try {
      const updated = await addCustomSubjectToCurriculum(
        user.uid,
        userData?.branch || 'cse',
        userData?.semester || '1',
        newSubjectName,
        newSubjectCode
      );
      setSubjects(updated);
      setNewSubjectName('');
      setNewSubjectCode('');
    } catch (err: unknown) {
      setSubjectError(err instanceof Error ? err.message : 'Failed to add subject.');
    } finally {
      setAddingSubject(false);
    }
  };

  const filteredNotes = notes.filter((note) =>
    matchesStructuredNoteSearch(note, searchQuery)
  );

  const filteredSubjects = subjects.filter((subject) =>
    matchesSubjectSearch(subject, searchQuery)
  );

  const filteredRecommendedNotes = filteredNotes.slice(0, 4);

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      {/* Main Content */}
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-7xl mx-auto flex flex-col gap-6 w-full">

        {/* Architectural Workspace Header */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 pb-5 border-b border-[#E5E5DF]">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono font-medium text-[#575752] bg-white border border-[#E5E5DF] px-2.5 py-0.5 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
              {userData?.branch?.toUpperCase() || 'CSE'} · SEMESTER {userData?.semester || '1'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              Welcome back, {user.displayName?.split(' ')[0] || 'Student'}
            </h1>
            <p className="text-sm text-[#575752]">
              Track your syllabus mastery, open shared course notes, and jump straight into AI revision tools.
            </p>
          </div>
          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
            <div className="relative flex-1 md:flex-initial">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={15} />
              <input
                type="text"
                placeholder="Search subjects, notes, universities..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-8 h-10 bg-white border border-[#E5E5DF] rounded-lg text-xs outline-none focus:border-[#1D4ED8] transition-colors w-full md:w-64 font-medium text-[#141413] placeholder-[#8A8A83]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8A83] hover:text-[#141413] cursor-pointer"
                  title="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <Button
              type="button"
              onClick={() => setIsUploadModalOpen(true)}
              className="h-10 px-4 bg-[#141413] hover:bg-[#272725] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus size={14} /> Upload Note
            </Button>
          </div>
        </header>

        {/* Core Metrics Row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <BarChart2 size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-medium text-[#8A8A83] block">Preparation Index</span>
              <span className="text-lg font-bold text-[#141413] tabular-nums">{overallPrepScore}% Ready</span>
              <div className="w-full max-w-[110px] h-1.5 bg-[#F1F1EC] rounded-full overflow-hidden mt-1.5">
                <div className="h-full bg-[#1D4ED8] rounded-full" style={{ width: `${overallPrepScore}%` }} />
              </div>
            </div>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0">
              <Award size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">Quizzes Taken</span>
              <span className="text-lg font-bold text-[#141413] tabular-nums">{totalQuizzes} Exams</span>
              <span className="text-[11px] text-[#575752] block">
                Avg <strong className="text-[#15803D] font-semibold">{avgQuizScore}/5</strong>
              </span>
            </div>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#F1F1EC] border border-[#E5E5DF] text-[#141413] flex items-center justify-center shrink-0">
              <Sparkles size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">AI Blueprints</span>
              <span className="text-lg font-bold text-[#141413] tabular-nums">{blueprintsCount} Maps</span>
              <span className="text-[11px] text-[#575752] block">Syllabus RAG active</span>
            </div>
          </div>

          <div className="bg-white p-4 sm:p-5 rounded-xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center shrink-0">
              <Flame size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">Study Streak</span>
              <span className="text-lg font-bold text-[#141413] tabular-nums">{streak} Days</span>
              <span className="text-[11px] text-[#575752] block">Daily check-in synced</span>
            </div>
          </div>
        </section>

        {/* Adaptive Panic Mode & Exam-Synced Peak Review */}
        {(() => {
          const panicCandidate = detectPanicModeCandidate(studyPlans);
          const peakDeck = flashcardDecks
            .map((deck) => ({ deck, peak: getDeckExamPeakInfo(deck, studyPlans) }))
            .find((item) => item.peak.daysUntilExam !== null && item.peak.daysUntilExam <= 3);

          if (!panicCandidate && !peakDeck) return null;
          return (
            <div className="space-y-3">
              {panicCandidate && (
                <section className="p-4 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert size={18} className="text-[#1D4ED8] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-[#1E3A8A]">
                        Need a Calm 2-Hour Rescue Sprint?
                      </p>
                      <p className="text-xs text-[#1E40AF] mt-0.5">{panicCandidate.reason}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/dashboard/focus?mode=panic&variant=2h&subject=${encodeURIComponent(panicCandidate.subject)}`
                        )
                      }
                      className="h-8 px-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold cursor-pointer"
                    >
                      Start 2-Hr Sprint
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/dashboard/focus?mode=panic&variant=1h&subject=${encodeURIComponent(panicCandidate.subject)}`
                        )
                      }
                      className="h-8 px-3 rounded-lg bg-white border border-[#C7D2FE] text-[#1E3A8A] text-xs font-semibold cursor-pointer"
                    >
                      60-Min Blitz
                    </button>
                  </div>
                </section>
              )}

              {peakDeck && (
                <section className="p-3.5 rounded-xl bg-white border border-[#E5E5DF] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Layers size={16} className="text-[#1D4ED8] shrink-0" />
                    <p className="text-xs text-[#141413]">
                      <span className="font-bold">{peakDeck.deck.title || peakDeck.deck.subject}:</span>{' '}
                      {peakDeck.peak.daysUntilExam === 0
                        ? 'Exam today'
                        : peakDeck.peak.daysUntilExam === 1
                        ? 'Exam tomorrow'
                        : `Exam in ${peakDeck.peak.daysUntilExam} days`}{' '}
                      · <span className="font-semibold text-[#1D4ED8]">{peakDeck.peak.highRiskCount} high-risk cards</span> queued for peak recall
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        `/dashboard/viewer?noteId=${encodeURIComponent(peakDeck.deck.noteId || peakDeck.deck.id)}&tab=flashcards`
                      )
                    }
                    className="h-7 px-3 rounded-md bg-[#141413] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Review Peak Cards
                  </button>
                </section>
              )}
            </div>
          );
        })()}

        {/* Live Student Performance Prediction Card */}
        <section className="bg-white p-5 rounded-xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                overallReadiness.riskLevel === 'On Track'
                  ? 'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D]'
                  : overallReadiness.riskLevel === 'Moderate Risk'
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                  : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
              }`}
            >
              <Activity size={18} />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#141413]">
                  Predicted Pass Readiness: {overallReadiness.passPercent}% ({overallReadiness.prediction})
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                    overallReadiness.riskLevel === 'On Track'
                      ? 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]'
                      : overallReadiness.riskLevel === 'Moderate Risk'
                      ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                      : 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                  }`}
                >
                  {overallReadiness.riskLevel}
                </span>
              </div>
              <p className="text-xs text-[#575752]">
                Based on {(focusMinutes14d / 60).toFixed(1)} hrs Focus Space (14d), {overallPrepScore}% unit confidence, {avgQuizScore}/5 quiz avg, and {streak}d streak.
                {atRiskSubjects.length > 0 && (
                  <span className="inline-flex items-center gap-1 ml-1.5 text-[#BE123C] font-medium">
                    <AlertTriangle size={11} /> {atRiskSubjects.length} at-risk subject(s) detected (top: {atRiskSubjects[0].subject.name})
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {atRiskSubjects.length > 0 && (
              <button
                type="button"
                disabled={generatingRecovery}
                onClick={() => void handleQuickRecoveryPlan()}
                className="h-9 px-3.5 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles size={13} />
                {generatingRecovery ? 'Generating...' : `Recovery Plan: ${atRiskSubjects[0].subject.code}`}
              </button>
            )}
            <button
              type="button"
              onClick={() => router.push('/dashboard/performance')}
              className="h-9 px-3.5 bg-[#FBFBF9] hover:bg-[#F1F1EC] text-[#141413] border border-[#E5E5DF] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <TrendingUp size={13} className="text-[#1D4ED8]" />
              Performance AI
            </button>
          </div>
        </section>

        {/* Persistent Study Analytics (Weekly Hours, Subject Mastery Radar, Quiz Trend) */}
        <StudyAnalyticsCharts activities={recentActivities} subjects={subjects} />

        {/* Sub-View Switcher */}
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-[#E5E5DF] pb-3">
          <div className="inline-flex p-1 bg-[#F1F1EC] rounded-lg border border-[#E5E5DF]">
            <button
              type="button"
              onClick={() => setActiveView('tracker')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                activeView === 'tracker'
                  ? 'bg-white text-[#141413] shadow-xs'
                  : 'text-[#575752] hover:text-[#141413]'
              }`}
            >
              <Zap size={13} className={activeView === 'tracker' ? 'text-[#1D4ED8]' : ''} />
              Curriculum Progress Tracker
            </button>
            <button
              type="button"
              onClick={() => setActiveView('library')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                activeView === 'library'
                  ? 'bg-white text-[#141413] shadow-xs'
                  : 'text-[#575752] hover:text-[#141413]'
              }`}
            >
              <BookOpen size={13} className={activeView === 'library' ? 'text-[#1D4ED8]' : ''} />
              Curated Study Materials
            </button>
          </div>

          {activeView === 'tracker' && (
            <button
              type="button"
              onClick={handleResetProgress}
              className="text-xs font-medium text-[#8A8A83] hover:text-[#BE123C] transition-colors cursor-pointer"
            >
              Reset Progress
            </button>
          )}
        </div>

        {/* Dynamic Panels */}
        <AnimatePresence mode="wait">
          
          {/* TAB 1: CURRICULUM PROGRESS TREE */}
          {activeView === 'tracker' && (
            <motion.div
              key="tracker-panel"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-4"
            >
              {/* Add Custom Subject Form (unlimited subjects, auto-sorted) */}
              <form
                onSubmit={handleAddSubject}
                className="bg-white p-3.5 rounded-xl border border-[#E5E5DF] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <input
                  type="text"
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="Add new subject (e.g. Computer Graphics)..."
                  className="flex-1 px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs font-medium outline-none focus:border-[#1D4ED8] focus:bg-white"
                />
                <input
                  type="text"
                  value={newSubjectCode}
                  onChange={(e) => setNewSubjectCode(e.target.value)}
                  placeholder="Code (optional, e.g. CGR301)"
                  className="sm:w-44 px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs font-mono outline-none focus:border-[#1D4ED8] focus:bg-white"
                />
                <Button
                  type="submit"
                  disabled={addingSubject || !newSubjectName.trim()}
                  className="h-10 px-4 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Plus size={14} /> Add Subject
                </Button>
              </form>
              {subjectError && (
                <p className="text-xs font-semibold text-rose-600 px-1">{subjectError}</p>
              )}

              {searchQuery.trim() && (
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-900">
                      Search results for &quot;{searchQuery.trim()}&quot;: {filteredSubjects.length}{' '}
                      {filteredSubjects.length === 1 ? 'subject' : 'subjects'} &amp; {filteredNotes.length}{' '}
                      {filteredNotes.length === 1 ? 'note' : 'notes'}
                    </span>
                    <div className="flex items-center gap-2">
                      {filteredNotes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveView('library')}
                          className="px-3 py-1 bg-indigo-600 text-white rounded-lg text-[11px] font-bold hover:bg-indigo-700 cursor-pointer"
                        >
                          Open All in Study Materials →
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="px-2.5 py-1 bg-white border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {filteredNotes.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                      {filteredNotes.slice(0, 6).map((note) => (
                        <div
                          key={note.id}
                          className="bg-white p-3.5 rounded-xl border border-indigo-100 flex items-center justify-between gap-3 shadow-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{note.title}</p>
                            <p className="text-[10px] font-semibold text-slate-500 truncate">
                              {note.subject} · Sem {note.semester || '1'}
                              {note.university ? ` · ${note.university}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                void incrementView(note.id);
                                void openProtectedNote(note.id, note.url);
                              }}
                              className="px-2.5 py-1.5 bg-[#1E293B] text-white rounded-lg text-[10px] font-bold cursor-pointer"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                              className="px-2.5 py-1.5 bg-indigo-50 text-indigo-700 rounded-lg text-[10px] font-bold cursor-pointer"
                            >
                              AI Study
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {filteredSubjects.length > 0 ? (
                <div className="flex flex-col gap-4">
                  {filteredSubjects.map((subject) => {
                    const isExpanded = expandedSubject === subject.id;
                    
                    // Choose bar color based on progress
                    let barColor = "bg-rose-500";
                    let textColor = "text-rose-600";
                    let bgBadge = "bg-rose-50";
                    if (subject.progress >= 75) {
                      barColor = "bg-indigo-600";
                      textColor = "text-indigo-600";
                      bgBadge = "bg-indigo-50";
                    } else if (subject.progress >= 40) {
                      barColor = "bg-amber-500";
                      textColor = "text-amber-600";
                      bgBadge = "bg-amber-50";
                    }

                    return (
                      <div 
                        key={subject.id}
                        className="bg-white rounded-xl border border-[#E5E5DF] overflow-hidden"
                      >
                        {/* Subject Accordion Trigger */}
                        <button
                          onClick={() => setExpandedSubject(isExpanded ? null : subject.id)}
                          className="w-full px-5 py-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FBFBF9] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3.5 flex-1">
                            <div className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-semibold ${bgBadge} ${textColor} shrink-0`}>
                              {subject.code}
                            </div>
                            <div className="space-y-0.5">
                              <h3 className="font-semibold text-[#141413] text-sm">{subject.name}</h3>
                              <span className="text-[11px] text-[#8A8A83] block">
                                5 Core Curriculum Modules
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-5 self-stretch sm:self-auto justify-between border-t sm:border-t-0 border-[#E5E5DF] pt-2.5 sm:pt-0">
                            <div className="flex flex-col items-start sm:items-end justify-center">
                              <span className="text-[11px] text-[#8A8A83]">Readiness</span>
                              <span className={`text-sm font-bold tabular-nums ${textColor}`}>{subject.progress}%</span>
                            </div>
                            
                            <div className="w-28 h-1.5 bg-[#F1F1EC] rounded-full overflow-hidden hidden md:block">
                              <div className={`h-full ${barColor} rounded-full`} style={{ width: `${subject.progress}%` }} />
                            </div>

                            <div className="w-7 h-7 rounded-md bg-[#F1F1EC] flex items-center justify-center text-[#575752]">
                              {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </div>
                          </div>
                        </button>

                        {/* Subject Expanded Units List */}
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0 }}
                              animate={{ height: 'auto' }}
                              exit={{ height: 0 }}
                              className="overflow-hidden bg-[#F8FAFC]/50 border-t border-slate-50"
                            >
                              <div className="p-6 space-y-4">
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block pb-1 border-b border-slate-100">
                                  Course Curriculum Breakdown (5 Core Modules)
                                </span>

                                <div className="space-y-3">
                                  {subject.units?.map((unit, index) => {
                                    let unitBadgeColor = "bg-rose-50 text-rose-600 border border-rose-100";
                                    if (unit.confidence >= 75) {
                                      unitBadgeColor = "bg-indigo-50 text-indigo-600 border border-indigo-100";
                                    } else if (unit.confidence >= 40) {
                                      unitBadgeColor = "bg-amber-50 text-amber-600 border border-amber-100";
                                    }

                                    return (
                                      <div 
                                        key={unit.id}
                                        className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4"
                                      >
                                        <div className="space-y-1">
                                          <div className="flex items-center gap-2.5">
                                            <span className="text-[10px] font-black text-[#64748B] uppercase tracking-wider">
                                              MODULE {index + 1}
                                            </span>
                                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide ${unitBadgeColor}`}>
                                              {unit.confidence}% Confidence
                                            </span>
                                          </div>
                                          <h4 className="font-bold text-slate-800 text-xs leading-relaxed">{unit.name}</h4>
                                          
                                          {/* Sub-check indicators */}
                                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                                            <span className="flex items-center gap-1">
                                              <span className={`w-1.5 h-1.5 rounded-full ${unit.notesReviewed ? 'bg-indigo-600' : 'bg-slate-200'}`} />
                                              Notes Read
                                            </span>
                                            <span className="flex items-center gap-1">
                                              <span className={`w-1.5 h-1.5 rounded-full ${unit.flashcardsReviewed ? 'bg-indigo-600' : 'bg-slate-200'}`} />
                                              Flashcards Review
                                            </span>
                                            <span className="flex items-center gap-1">
                                              <span className={`w-1.5 h-1.5 rounded-full ${unit.blueprintsGenerated > 0 ? 'bg-indigo-600' : 'bg-slate-200'}`} />
                                              Blueprint: {unit.blueprintsGenerated || 0}
                                            </span>
                                            <span className="flex items-center gap-1">
                                              <span className={`w-1.5 h-1.5 rounded-full ${unit.quizzesTaken > 0 ? 'bg-indigo-600' : 'bg-slate-200'}`} />
                                              Best Quiz: {unit.bestQuizScore || 0}/5
                                            </span>
                                          </div>
                                        </div>

                                        {/* Action buttons */}
                                        <div className="flex flex-wrap items-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-slate-50">
                                          
                                          <button
                                            onClick={() => handleReviewNotes(subject.id, unit.id, subject.name)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                                            title="View syllabus notes file"
                                          >
                                            <FileText size={12} /> Notes
                                          </button>
                                          
                                          <button
                                            onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=flashcards&subjectId=${subject.id}&unitId=${unit.id}&topic=${encodeURIComponent(unit.name)}`)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-violet-50 hover:text-violet-600 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                                          >
                                            <Star size={12} /> Flashcards
                                          </button>

                                          <button
                                            onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=quiz&subjectId=${subject.id}&unitId=${unit.id}&topic=${encodeURIComponent(unit.name)}`)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-600 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                                          >
                                            <HelpCircle size={12} /> MCQ Quiz
                                          </button>

                                          <button
                                            onClick={() => router.push(`/dashboard/ai-tools/blueprint?subjectId=${subject.id}&unitId=${unit.id}&topic=${encodeURIComponent(unit.name)}`)}
                                            className="px-3.5 h-8.5 bg-[#1E293B] hover:bg-black text-white font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                                          >
                                            <TrendingUp size={12} /> Blueprint
                                          </button>

                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              ) : searchQuery.trim() && subjects.length > 0 ? (
                <div className="text-center py-12 bg-white border border-slate-100 rounded-3xl shadow-sm space-y-3">
                  <Search size={32} className="mx-auto text-slate-300" />
                  <h3 className="font-bold text-slate-700 text-sm">
                    No curriculum subjects matching &quot;{searchQuery.trim()}&quot;
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Clear Search
                  </button>
                </div>
              ) : (
                <div className="text-center py-14 bg-white border border-[#E5E5DF] rounded-xl space-y-2">
                  <BookOpen size={32} className="mx-auto text-[#8A8A83]" />
                  <h3 className="font-semibold text-[#141413] text-sm">No Curriculum Assigned</h3>
                  <p className="text-xs text-[#575752] max-w-xs mx-auto">Complete your branch and semester setup in Settings to generate your syllabus tracker.</p>
                </div>
              )}
            </motion.div>
          )}

          {/* TAB 2: CURATED STUDY MATERIALS (ORIGINAL NOTES LIBRARY VIEW) */}
          {activeView === 'library' && (
            <motion.div
              key="library-panel"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-8"
            >
              {/* Recommended Notes Horizontal List */}
              {filteredRecommendedNotes.length > 0 && (
                <section>
                  <div className="flex items-center gap-2 mb-4">
                    <Sparkles size={16} className="text-amber-500" />
                    <h2 className="text-base font-bold text-[#1E293B]">Recommended Quality Notes</h2>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredRecommendedNotes.map((note) => (
                      <div
                        key={note.id}
                        className="bg-white p-5 rounded-xl border border-[#E5E5DF] hover:border-[#C7D2FE] transition-colors flex flex-col justify-between gap-4 text-left"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center shrink-0">
                              <FileText size={18} />
                            </div>
                            <div className="min-w-0">
                              <h3 className="font-semibold text-[#141413] text-sm truncate">{note.title}</h3>
                              <p className="text-xs text-[#575752] truncate">{note.subject}</p>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] text-[10px] font-mono font-medium rounded shrink-0">
                            FEATURED
                          </span>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[#F1F1EC]">
                          <div className="flex items-center gap-4 text-xs text-[#8A8A83] font-medium tabular-nums">
                            <span className="inline-flex items-center gap-1"><Eye size={13} /> {note.views || 0}</span>
                            <span className="inline-flex items-center gap-1"><ThumbsUp size={13} /> {note.likes || 0}</span>
                            <span className="inline-flex items-center gap-1 text-[#1D4ED8]"><Download size={13} /> {note.downloads || 0}</span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => { incrementView(note.id); void openProtectedNote(note.id, note.url); }}
                              className="h-8 px-3 bg-[#141413] text-white rounded-lg font-semibold text-xs inline-flex items-center gap-1.5 hover:bg-[#272725] transition-colors cursor-pointer"
                            >
                              <Eye size={13} /> Open
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleLike(note.id, user.uid, { ...note })}
                              className={`w-8 h-8 border rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                likedIds.has(note.id)
                                  ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#1D4ED8]'
                                  : 'border-[#E5E5DF] text-[#575752] hover:bg-[#F1F1EC]'
                              }`}
                            >
                              <ThumbsUp size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (user) toggleBookmark(user.uid, note.id, { ...note });
                              }}
                              className="w-8 h-8 border border-[#E5E5DF] rounded-lg flex items-center justify-center text-[#575752] hover:bg-[#F1F1EC] transition-colors cursor-pointer"
                            >
                              <Bookmark size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* All notes arranged by Semester -> Subject */}
              <section>
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-base font-bold text-[#1E293B]">Semester &amp; Subject-Wise Notes</h2>
                  <Button 
                    onClick={() => setIsUploadModalOpen(true)}
                    className="h-9 px-3.5 bg-slate-900 text-white hover:bg-black font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={14} /> Upload PDF
                  </Button>
                </div>
                <SemesterSubjectNotesGrid
                  notes={filteredNotes}
                  currentUserId={user.uid}
                  initialBranch="all"
                  initialSemester="all"
                  onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                  onBookmark={(note) => {
                    if (user) void toggleBookmark(user.uid, note.id, { ...note });
                  }}
                  emptyMessage="No notes found matching your current filter."
                />
              </section>
            </motion.div>
          )}

        </AnimatePresence>

      </main>

      {/* Modals */}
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
