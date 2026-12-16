"use client";

import React, { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import ExamTimetableBuilder from '@/components/ExamTimetableBuilder';
import ExamCheatSheetModal from '@/components/ExamCheatSheetModal';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { doc, setDoc, deleteDoc, collection, onSnapshot, query } from 'firebase/firestore';
import { generateAI } from '@/lib/aiClient';
import { getLocalDaysRemaining, sanitizePlanDocId } from '@/lib/studyPlanUtils';
import { detectPanicModeCandidate } from '@/lib/panicMode';
import {
  computeUnitTimeAllocations,
  PYQAnalysisRecord,
} from '@/lib/pyqPredictor';
import {
  calculateUnitConfidence,
  getCurriculumProgress,
} from '@/lib/curriculumData';
import { toast } from 'sonner';
import { 
  CalendarRange, 
  Sparkles, 
  ChevronRight, 
  Check, 
  Loader2,
  Trash2,
  AlertTriangle,
  X,
  Target,
  FileSpreadsheet,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface PlanDay {
  day: number;
  title: string;
  tasks: string[];
}

interface PlannerUserData {
  branch?: string;
  semester?: string;
}

interface StudyPlan {
  id: string;
  subject: string;
  examDate: string;
  daysRemaining: number;
  branch: string;
  semester: string;
  plan: PlanDay[];
  progress: string[];
  updatedAt: string;
}

function normalizePlanDays(rawPlan: unknown): PlanDay[] {
  if (!Array.isArray(rawPlan)) return [];
  return rawPlan
    .map((item, idx) => {
      const d = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawTasks = d.tasks;
      const tasks = Array.isArray(rawTasks)
        ? rawTasks.map((t) => String(t ?? '').trim()).filter(Boolean)
        : typeof rawTasks === 'string' && rawTasks.trim()
        ? [rawTasks.trim()]
        : [];
      const dayNum = Number(d.day);
      const title = String(d.title ?? d.topic ?? `Day ${idx + 1}`).trim() || `Day ${idx + 1}`;
      return {
        day: Number.isFinite(dayNum) && dayNum > 0 ? dayNum : idx + 1,
        title,
        tasks,
      };
    })
    .filter((d) => d.title.length > 0 || d.tasks.length > 0);
}

function normalizeStudyPlan(id: string, rawData: unknown): StudyPlan {
  const data = (rawData && typeof rawData === 'object' ? rawData : {}) as Record<string, unknown>;
  const subjectRaw = data.subject ?? data.subjectName ?? 'Untitled Roadmap';
  const progressRaw = Array.isArray(data.progress) ? data.progress.map((p) => String(p)) : [];
  return {
    id,
    subject: String(subjectRaw || 'Untitled Roadmap'),
    examDate: typeof data.examDate === 'string' ? data.examDate : '',
    daysRemaining: typeof data.daysRemaining === 'number' ? data.daysRemaining : 0,
    branch: typeof data.branch === 'string' ? data.branch : 'cse',
    semester: typeof data.semester === 'string' ? data.semester : '1',
    plan: normalizePlanDays(data.plan),
    progress: progressRaw,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

function createSeparatePlanId(baseId: string): string {
  return `${baseId}_${Date.now().toString(36)}`;
}

function formatPlanCountdown(plan: StudyPlan): { label: string; isExpired: boolean } {
  const daysLeft = getLocalDaysRemaining(plan.examDate);
  if (daysLeft === null) {
    return { label: `Exam in ${plan.daysRemaining} days`, isExpired: false };
  }
  if (daysLeft < 0) {
    const ago = Math.abs(daysLeft);
    return { label: `Expired · ${ago} ${ago === 1 ? 'day' : 'days'} ago`, isExpired: true };
  }
  if (daysLeft === 0) {
    return { label: 'Exam Today', isExpired: false };
  }
  if (daysLeft === 1) {
    return { label: 'Exam Tomorrow', isExpired: false };
  }
  return { label: `Exam in ${daysLeft} days`, isExpired: false };
}

function PlannerPageContent() {
  const searchParams = useSearchParams();
  const initialSubjectParam = searchParams.get('subject') || '';
  const { user, loading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();
  const [userData, setUserData] = useState<PlannerUserData | null>(null);

  // Form inputs
  const [subject, setSubject] = useState(initialSubjectParam);
  const [examDate, setExamDate] = useState('');
  const [dailyHours, setDailyHours] = useState(4);
  const [loadingUser, setLoadingUser] = useState(true);

  // Planner states
  const [generating, setGenerating] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingConflictPlan, setPendingConflictPlan] = useState<StudyPlan | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [savedPlans, setSavedPlans] = useState<StudyPlan[]>([]);
  const [pyqBySubjectKey, setPyqBySubjectKey] = useState<Record<string, PYQAnalysisRecord>>({});
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [matchingCircles, setMatchingCircles] = useState<{ id: string; name: string; memberCount: number; subject?: string; examDate?: string }[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [optimisticProgress, setOptimisticProgress] = useState<Record<string, string[]>>({});
  const [plannerMode, setPlannerMode] = useState<'exam-mode' | 'single-subject'>('exam-mode');

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  // Fetch user data and saved plans in real time
  useEffect(() => {
    if (!user || !mounted) return;

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (userDoc) => {
        if (userDoc.exists()) {
          setUserData(userDoc.data() as PlannerUserData);
        }
        setLoadingUser(false);
      },
      (err) => {
        console.error("Error listening to user profile:", err);
        setLoadingUser(false);
      }
    );

    // Listen to saved plans
    const q = query(collection(db, 'users', user.uid, 'studyPlans'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const plans = snapshot.docs
        .map((docSnap) => normalizeStudyPlan(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const da = a.examDate || '';
          const dbDate = b.examDate || '';
          if (da !== dbDate) return da.localeCompare(dbDate);
          return (a.subject || '').localeCompare(b.subject || '', undefined, {
            numeric: true,
            sensitivity: 'base',
          });
        });
      setSavedPlans(plans);
      setActivePlanId((prev) => (prev && plans.some((p) => p.id === prev) ? prev : plans[0]?.id ?? null));
    }, (error) => {
      console.error("Error loading plans:", error);
      toast.error('Could not load study plans.');
    });

    const unsubPyq = onSnapshot(
      collection(db, 'users', user.uid, 'pyqAnalytics'),
      (snap) => {
        const next: Record<string, PYQAnalysisRecord> = {};
        snap.docs.forEach((d) => {
          next[d.id] = d.data() as PYQAnalysisRecord;
        });
        setPyqBySubjectKey(next);
      },
      (err) => {
        console.warn('Could not load PYQ analytics:', err);
      }
    );

    const unsubCircles = onSnapshot(
      collection(db, 'circles'),
      (snap) => {
        setMatchingCircles(
          snap.docs.map((d) => ({
            id: d.id,
            name: String(d.data().name || 'Study Circle'),
            memberCount: Number(d.data().memberCount || 1),
            subject: typeof d.data().subject === 'string' ? d.data().subject : undefined,
            examDate: typeof d.data().examDate === 'string' ? d.data().examDate : undefined,
          }))
        );
      },
      () => {}
    );

    return () => {
      unsubUser();
      unsubscribe();
      unsubPyq();
      unsubCircles();
    };
  }, [user, mounted]);

  const activePlan = savedPlans.find((p) => p.id === activePlanId) || savedPlans[0] || null;
  const checkedTasks = activePlan
    ? (optimisticProgress[activePlan.id] ?? activePlan.progress ?? [])
    : [];

  const formPyq = subject.trim() ? pyqBySubjectKey[sanitizePlanDocId(subject)] || null : null;
  const activePyq =
    formPyq || (activePlan ? pyqBySubjectKey[sanitizePlanDocId(activePlan.subject)] || null : null);

  const unitConfidenceMap: Record<string, number> = {};
  if (user && userData) {
    const subs = getCurriculumProgress(user.uid, userData.branch || 'cse', userData.semester || '1');
    subs.forEach((s) =>
      s.units.forEach((u) => {
        const conf = calculateUnitConfidence(u);
        unitConfidenceMap[u.name] = conf;
        unitConfidenceMap[u.name.toLowerCase()] = conf;
      })
    );
  }

  const formDaysLeft = getLocalDaysRemaining(examDate);
  const previewTotalHours =
    (formDaysLeft && formDaysLeft > 0 ? formDaysLeft : activePlan?.daysRemaining || 5) *
    Math.max(1, dailyHours);
  const pyqAllocations = activePyq
    ? computeUnitTimeAllocations({
        unitStats: activePyq.unitStats || [],
        totalHours: previewTotalHours,
        unitConfidenceMap,
      })
    : [];

  const panicCandidate = detectPanicModeCandidate(savedPlans);
  const activePlanSlug = activePlan ? sanitizePlanDocId(activePlan.subject) : '';
  const matchedCircleForActive = activePlan
    ? matchingCircles.find((c) => {
        if (!c.subject || !c.examDate || !activePlan.examDate) return false;
        const cSlug = sanitizePlanDocId(c.subject);
        const subjectMatches = cSlug === activePlanSlug || cSlug.includes(activePlanSlug) || activePlanSlug.includes(cSlug);
        return subjectMatches && c.examDate === activePlan.examDate;
      }) || null
    : null;

  const matchingExistingPlan = subject.trim()
    ? savedPlans.find(
        (p) =>
          p.id === sanitizePlanDocId(subject) ||
          (p.subject || '').trim().toLowerCase() === subject.trim().toLowerCase()
      ) || null
    : null;

  const generateAndSavePlan = async (mode: 'create' | 'separate' | 'replace', existingPlan?: StudyPlan | null) => {
    const cleanSubject = subject.trim();
    if (!cleanSubject || !examDate || !user) return;

    const daysRemaining = getLocalDaysRemaining(examDate);
    if (daysRemaining === null || daysRemaining <= 0) {
      setFormError('Exam date must be in the future.');
      return;
    }

    if (daysRemaining > 30) {
      setFormError('Please enter an exam date within the next 30 days for a targeted schedule.');
      return;
    }

    setFormError('');
    setPendingConflictPlan(null);
    setGenerating(true);
    try {
      const pyqForSubject = pyqBySubjectKey[sanitizePlanDocId(cleanSubject)] || null;
      let pyqGuidance = '';
      if (pyqForSubject && pyqForSubject.unitStats.length > 0) {
        const allocs = computeUnitTimeAllocations({
          unitStats: pyqForSubject.unitStats,
          totalHours: daysRemaining * Math.max(1, dailyHours),
          unitConfidenceMap,
        });
        const unitLines = allocs
          .map(
            (a) =>
              `- ${a.unit}: ${a.weightagePct}% marks share, ${a.allocatedHours} hrs (${a.sessionMinutes}-min ${a.focusStyle} blocks). Focus topics: ${a.sampleTopics.join(', ')}`
          )
          .join('\n');
        const repeatLines = (pyqForSubject.repeatedTopics || [])
          .slice(0, 6)
          .map((t) => `- ${t.topic} (${t.paperCount}/${t.totalPapers} PYQs, ~${t.avgMarks}M, ${t.dominantType})`)
          .join('\n');
        pyqGuidance = `${unitLines}\nRepeated High-Yield Topics:\n${repeatLines}`;
      }

      const generatedPlan = await generateAI({
        type: 'planner',
        subject: cleanSubject,
        daysRemaining,
        branch: userData?.branch || 'cse',
        semester: userData?.semester || '1',
        syllabusText: pyqGuidance || undefined,
      });

      const normalizedDays = normalizePlanDays(generatedPlan);
      if (normalizedDays.length > 0) {
        const baseId = sanitizePlanDocId(cleanSubject);
        const planId =
          mode === 'replace' && existingPlan
            ? existingPlan.id
            : mode === 'separate'
            ? createSeparatePlanId(baseId)
            : baseId;

        const planDocRef = doc(db, 'users', user.uid, 'studyPlans', planId);
        const planPayload: StudyPlan = {
          id: planId,
          subject: cleanSubject,
          examDate,
          daysRemaining,
          branch: userData?.branch || 'cse',
          semester: userData?.semester || '1',
          plan: normalizedDays,
          progress: [],
          updatedAt: new Date().toISOString(),
        };

        await setDoc(planDocRef, planPayload);
        setActivePlanId(planId);
        setOptimisticProgress((prev) => {
          const next = { ...prev };
          delete next[planId];
          return next;
        });
        setSubject('');
        setExamDate('');
        toast.success(`Study roadmap for "${cleanSubject}" created!`);
      } else {
        throw new Error('AI did not return a valid day-by-day study schedule.');
      }
    } catch (err) {
      console.error('Error creating plan:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Failed to generate plan. Please verify your exam date and try again.';
      setFormError(message);
      toast.error(message);
    } finally {
      setGenerating(false);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !examDate || !user) return;

    const daysRemaining = getLocalDaysRemaining(examDate);
    if (daysRemaining === null || daysRemaining <= 0) {
      setFormError('Exam date must be in the future.');
      return;
    }
    if (daysRemaining > 30) {
      setFormError('Please enter an exam date within the next 30 days for a targeted schedule.');
      return;
    }

    setFormError('');
    if (matchingExistingPlan) {
      setPendingConflictPlan(matchingExistingPlan);
      return;
    }

    await generateAndSavePlan('create');
  };

  const handleDeletePlan = async (planId: string) => {
    if (!user || deletingPlanId) return;
    setDeletingPlanId(planId);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'studyPlans', planId));
      setConfirmDeleteId(null);
      if (pendingConflictPlan?.id === planId) {
        setPendingConflictPlan(null);
      }
      toast.success('Study roadmap deleted.');
    } catch (err) {
      console.error('Error deleting plan:', err);
      setFormError('Could not delete roadmap. Please try again.');
      toast.error('Could not delete roadmap.');
    } finally {
      setDeletingPlanId(null);
    }
  };

  const handleToggleTask = async (dayKey: string) => {
    if (!user || !activePlan) return;

    const planId = activePlan.id || sanitizePlanDocId(activePlan.subject);
    const current = optimisticProgress[planId] ?? activePlan.progress ?? [];
    const updatedTasks = current.includes(dayKey)
      ? current.filter((k) => k !== dayKey)
      : [...current, dayKey];

    setOptimisticProgress((prev) => ({ ...prev, [planId]: updatedTasks }));

    // Save to Firestore
    try {
      const planDocRef = doc(db, 'users', user.uid, 'studyPlans', planId);
      await setDoc(planDocRef, { progress: updatedTasks }, { merge: true });
      setOptimisticProgress((prev) => {
        const next = { ...prev };
        delete next[planId];
        return next;
      });
    } catch (err) {
      console.error("Error updating progress:", err);
      setOptimisticProgress((prev) => {
        const next = { ...prev };
        delete next[planId];
        return next;
      });
      toast.error('Could not save task progress.');
    }
  };

  const selectPlan = (plan: StudyPlan) => {
    setActivePlanId(plan.id);
  };

  // Helper stats
  const totalTasks = activePlan?.plan?.reduce((acc: number, day: PlanDay) => acc + day.tasks.length, 0) || 0;
  const completedTasksCount = checkedTasks.length;
  const completionPercentage = totalTasks > 0 ? Math.round((completedTasksCount / totalTasks) * 100) : 0;

  if (!mounted || loading || !user || loadingUser) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full flex flex-col gap-6">
        
        {/* Architectural Header */}
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Exam Scheduling
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">Study Planner</h1>
            <p className="text-sm text-[#575752]">
              Personalized multi-exam timetables weighted by readiness &amp; numerical load, plus single-subject roadmaps.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#E5E5DF] bg-white p-1">
              <button
                type="button"
                onClick={() => setPlannerMode('exam-mode')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  plannerMode === 'exam-mode'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#575752] hover:text-[#141413]'
                }`}
              >
                Exam Mode Timetable
              </button>
              <button
                type="button"
                onClick={() => setPlannerMode('single-subject')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  plannerMode === 'single-subject'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#575752] hover:text-[#141413]'
                }`}
              >
                Single Subject ({savedPlans.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                router.push(
                  `/dashboard/focus?mode=panic&subject=${encodeURIComponent(
                    panicCandidate?.subject || activePlan?.subject || 'Upcoming Exam'
                  )}`
                )
              }
              className="px-3 py-1.5 bg-white border border-[#E5E5DF] hover:border-[#C7D2FE] text-[#141413] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldAlert size={13} className="text-[#1D4ED8]" /> Need a Rescue Sprint?
            </button>
          </div>
        </header>

        {panicCandidate && (
          <section className="p-4 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldAlert size={18} className="text-[#1D4ED8] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-[#1E3A8A]">
                  Calm 2-Hour Rescue Sprint Available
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
                Start 2-Hour Rescue Sprint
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

        {plannerMode === 'exam-mode' ? (
          <ExamTimetableBuilder
            userId={user.uid}
            branch={(userData?.branch || 'cse').toLowerCase()}
            semester={String(userData?.semester || '1')}
          />
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          
          {/* Left panel: Plan Creator & Saved list */}
          <div className="lg:col-span-1 flex flex-col gap-5">
            
            {/* Create Plan Form */}
            <div className="bg-white p-6 rounded-xl border border-[#E5E5DF] flex flex-col gap-5">
              <div>
                <h2 className="text-base font-bold text-[#141413]">Create Roadmap</h2>
                <p className="text-xs text-[#575752] mt-0.5">Generate a day-by-day revision schedule</p>
              </div>

              <form onSubmit={handleCreatePlan} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#575752] block">Subject Name</label>
                  <input
                    required
                    type="text"
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setPendingConflictPlan(null);
                      setFormError('');
                    }}
                    placeholder="e.g. Database Management Systems"
                    className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors font-medium text-xs text-[#141413]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#575752] block">Exam Date</label>
                  <input
                    required
                    type="date"
                    value={examDate}
                    onChange={(e) => {
                      setExamDate(e.target.value);
                      setFormError('');
                    }}
                    className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors font-medium text-xs text-[#141413] cursor-pointer"
                  />
                </div>

                {formPyq && (
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#1D4ED8] flex items-center gap-1">
                        <Target size={13} /> PYQ Weightage Active ({formPyq.top3CoveragePct}% in Top 3 Units)
                      </span>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white text-[#1D4ED8]">
                        {formPyq.dominantStyle}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#575752]">
                      <span>Daily Study Hours:</span>
                      <input
                        type="number"
                        min={1}
                        max={14}
                        value={dailyHours}
                        onChange={(e) => setDailyHours(Math.max(1, Math.min(14, Number(e.target.value) || 4)))}
                        className="w-16 px-2 py-1 bg-white border border-indigo-200 rounded text-xs font-semibold text-[#141413]"
                      />
                    </div>
                  </div>
                )}

                {formError && (
                  <div className="p-2.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[11px] font-medium text-[#BE123C]">
                    {formError}
                  </div>
                )}

                {pendingConflictPlan ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                    <div className="flex items-start gap-2 text-amber-900">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                      <p className="text-[11px] leading-relaxed font-medium">
                        A roadmap for <span className="font-bold">&quot;{pendingConflictPlan.subject}&quot;</span> already exists ({pendingConflictPlan.progress?.length || 0} completed tasks). Replacing it will overwrite its progress.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => void generateAndSavePlan('separate', pendingConflictPlan)}
                        className="flex-1 h-8 px-2.5 bg-[#141413] hover:bg-[#272725] text-white text-[11px] font-semibold rounded-lg cursor-pointer"
                      >
                        Keep Both (New)
                      </button>
                      <button
                        type="button"
                        disabled={generating}
                        onClick={() => void generateAndSavePlan('replace', pendingConflictPlan)}
                        className="flex-1 h-8 px-2.5 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold rounded-lg cursor-pointer"
                      >
                        Replace Existing
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingConflictPlan(null)}
                        className="h-8 px-2 bg-white border border-amber-200 text-amber-900 rounded-lg text-[11px] font-semibold cursor-pointer"
                        aria-label="Cancel overwrite confirmation"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                ) : (
                  matchingExistingPlan && (
                    <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200 flex items-start gap-2 text-[11px] text-amber-800">
                      <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        Existing roadmap found for <span className="font-semibold">{matchingExistingPlan.subject}</span>; you will be prompted to keep both or replace.
                      </span>
                    </div>
                  )
                )}

                <button
                  type="submit"
                  disabled={generating || !subject.trim() || !examDate}
                  className="w-full h-10 bg-[#141413] hover:bg-[#272725] text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {generating ? (
                    <>
                      <Loader2 className="animate-spin" size={14} />
                      Analyzing Syllabus...
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} />
                      Generate Roadmap
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Saved Roadmaps list */}
            <div className="bg-white p-6 rounded-xl border border-[#E5E5DF] flex flex-col gap-3">
              <h2 className="text-xs font-mono uppercase tracking-wider text-[#8A8A83]">Your Study Plans</h2>
              
              {savedPlans.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                  {savedPlans.map((plan) => {
                    const countdown = formatPlanCountdown(plan);
                    const isSelected = activePlan?.id === plan.id;
                    const isConfirming = confirmDeleteId === plan.id;
                    return (
                      <div
                        key={plan.id}
                        className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                          isSelected
                            ? 'border-indigo-300 bg-indigo-50/20 text-indigo-700'
                            : 'border-slate-100 bg-white text-slate-600 hover:border-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectPlan(plan)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold block truncate">{plan.subject}</span>
                            {countdown.isExpired && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold uppercase shrink-0">
                                Expired
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[10px] font-semibold uppercase mt-0.5 tracking-wider block ${
                              countdown.isExpired ? 'text-rose-600' : 'text-slate-400'
                            }`}
                          >
                            {countdown.label}
                          </span>
                        </button>

                        {isConfirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={deletingPlanId === plan.id}
                              onClick={() => void handleDeletePlan(plan.id)}
                              className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              {deletingPlanId === plan.id ? '...' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                              aria-label="Cancel delete"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(plan.id)}
                              aria-label={`Delete ${plan.subject}`}
                              title="Delete roadmap"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                            <ChevronRight size={15} className="text-slate-400" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center p-6 bg-slate-50/50 border border-slate-100 rounded-2xl">
                  <CalendarRange size={24} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-[10px] font-bold text-slate-400 uppercase">No Active Schedulers</p>
                </div>
              )}
            </div>

          </div>

          {/* Right panel: Timeline & Checklist view */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            
            <AnimatePresence mode="wait">
              {generating ? (
                <motion.div 
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="bg-white border border-slate-100 rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-4 h-[400px]"
                >
                  <div className="w-16 h-16 bg-indigo-50 border border-indigo-100 rounded-3xl flex items-center justify-center text-indigo-600 animate-spin">
                    <Loader2 size={32} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#1E293B]">Analyzing Curricula & Exam Scope</h3>
                    <p className="text-xs text-slate-500 font-medium mt-1">Applying Gemini intelligence to generate schedules...</p>
                  </div>
                </motion.div>
              ) : activePlan ? (
                <motion.div
                  key="timeline"
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col gap-6"
                >
                  
                  {/* Progress Header */}
                  <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm flex flex-col gap-4">
                    <div className="flex justify-between items-start gap-3">
                      <div>
                        <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">REVISION CHECKLIST</span>
                        <h2 className="text-2xl font-black text-slate-800 mt-1">{activePlan.subject}</h2>
                        <p className="text-xs text-slate-500 mt-1">
                          {formatPlanCountdown(activePlan).label}
                          {activePlan.examDate ? ` (${activePlan.examDate})` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSheetModalOpen(true)}
                          className="h-8 px-2.5 bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileSpreadsheet size={13} /> 1-Page Cheat-Sheet
                        </button>
                        <span className="px-3 py-1 bg-green-50 text-green-700 text-xs font-black rounded-full">
                          {completionPercentage}% Done
                        </span>
                        {confirmDeleteId === activePlan.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingPlanId === activePlan.id}
                              onClick={() => void handleDeletePlan(activePlan.id)}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                            >
                              {deletingPlanId === activePlan.id ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer"
                              aria-label="Cancel delete"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(activePlan.id)}
                            aria-label={`Delete ${activePlan.subject}`}
                            title="Delete this study plan"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>

                    {matchedCircleForActive && (
                      <div className="p-2.5 rounded-lg bg-[#FBFBF9] border border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-[#141413] inline-flex items-center gap-1.5">
                          <Users size={13} className="text-[#1D4ED8]" />
                          <span className="font-semibold">{matchedCircleForActive.memberCount}</span> classmates in{' '}
                          <span className="font-semibold">{matchedCircleForActive.name}</span> are prepping for{' '}
                          {matchedCircleForActive.subject} on {matchedCircleForActive.examDate}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            router.push(`/dashboard/circles/chat?circleId=${encodeURIComponent(matchedCircleForActive.id)}`)
                          }
                          className="h-7 px-2.5 rounded-md bg-[#141413] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Join Sprint
                        </button>
                      </div>
                    )}

                    {/* Progress Bar */}
                    <div className="space-y-1">
                      <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${completionPercentage}%` }}
                          className="h-full bg-indigo-600 rounded-full"
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-black text-slate-400 uppercase tracking-widest pt-1">
                        <span>Tasks Completed</span>
                        <span>{completedTasksCount} / {totalTasks} Tasks</span>
                      </div>
                    </div>

                    {activePyq && pyqAllocations.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-[#1D4ED8] flex items-center gap-1.5">
                            <Target size={13} /> PYQ Smart Hour Allocation ({previewTotalHours}h total · {activePyq.numericalOverallPct}% Practice)
                          </span>
                          <button
                            type="button"
                            onClick={() => router.push('/dashboard/pyq')}
                            className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            Edit PYQs
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {pyqAllocations.slice(0, 4).map((alloc) => (
                            <div
                              key={alloc.unit}
                              className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#E5E5DF] flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#141413] truncate">{alloc.unit}</p>
                                <p className="text-[10px] text-[#575752]">
                                  {alloc.weightagePct}% marks · {alloc.sessionMinutes}m {alloc.focusStyle} blocks
                                </p>
                              </div>
                              <span className="px-2 py-1 rounded-lg bg-indigo-50 text-[#1D4ED8] text-xs font-bold shrink-0">
                                {alloc.allocatedHours}h
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Day Timeline */}
                  <div className="flex flex-col gap-6 pl-4 relative border-l-2 border-slate-200 ml-4 py-2">
                    {activePlan.plan.map((day: PlanDay, dIdx: number) => (
                      <div key={dIdx} className="relative pl-8">
                        {/* Dot Anchor */}
                        <div className="absolute left-[-9px] top-1.5 w-4.5 h-4.5 bg-indigo-600 border-4 border-white rounded-full shadow-sm" />
                        
                        <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm space-y-4">
                          <div>
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">DAY {day.day}</span>
                            <h3 className="text-base font-bold text-slate-900 mt-0.5">{day.title}</h3>
                          </div>

                          {/* Task Checkboxes */}
                          <div className="flex flex-col gap-2.5">
                            {day.tasks.map((task, tIdx) => {
                              const taskKey = `${dIdx}-${tIdx}`;
                              const isChecked = checkedTasks.includes(taskKey);

                              return (
                                <button
                                  key={tIdx}
                                  onClick={() => handleToggleTask(taskKey)}
                                  className={`w-full p-3 border rounded-xl text-left flex items-start gap-3 transition-all cursor-pointer ${
                                    isChecked
                                      ? 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                                      : 'bg-white border-slate-100 text-slate-700 hover:border-slate-200 hover:shadow-sm'
                                  }`}
                                >
                                  <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border ${
                                    isChecked ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'
                                  }`}>
                                    {isChecked && <Check size={12} />}
                                  </div>
                                  <span className="text-xs font-semibold leading-relaxed">{task}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                </motion.div>
              ) : (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="bg-white border border-slate-100 rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-4 h-[400px]"
                >
                  <div className="w-16 h-16 bg-slate-100 border border-slate-200 rounded-3xl flex items-center justify-center text-slate-300">
                    <CalendarRange size={32} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#1E293B]">No Study Plans Active</h3>
                    <p className="text-xs text-slate-500 font-medium mt-1">
                      Input your upcoming exam details on the left, and let Gemini compile a dedicated revision schedule!
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

          </div>

        </div>
        )}

      </main>

      {activePlan && (
        <ExamCheatSheetModal
          open={sheetModalOpen}
          onClose={() => setSheetModalOpen(false)}
          userId={user.uid}
          subject={activePlan.subject}
          branch={userData?.branch || 'cse'}
          semester={userData?.semester || '1'}
        />
      )}
    </div>
  );
}

export default function PlannerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
          <Loader2 className="animate-spin text-[#1E293B]" size={40} />
        </div>
      }
    >
      <PlannerPageContent />
    </Suspense>
  );
}
