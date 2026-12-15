"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '@/lib/firebase';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Subject,
  subscribeCurriculumProgress,
  subscribeStudyStats,
} from '@/lib/curriculumData';
import {
  ExamPaperConfig,
  ExamSlot,
  MasterExamTimetable,
  NATURE_LABEL,
  NATURE_WEIGHT,
  SessionStyle,
  SubjectNature,
  SubjectsPerDay,
  TimetableConstraints,
  buildPapersFromTelemetry,
  buildPersonalizedExamTimetable,
  classifySubjectNature,
} from '@/lib/examTimetable';
import { getLocalDaysRemaining } from '@/lib/studyPlanUtils';
import { toast } from 'sonner';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Flame,
  Plus,
  RefreshCw,
  Sparkles,
  Timer,
  Trash2,
  Wand2,
} from 'lucide-react';

interface ExamTimetableBuilderProps {
  userId: string;
  branch: string;
  semester: string;
}

const DEFAULT_CONSTRAINTS: TimetableConstraints = {
  subjectsPerDay: 2,
  weekdayHours: 4,
  weekendHours: 8,
  sessionStyle: 'morning-heavy',
  mvpMode: false,
};

export default function ExamTimetableBuilder({
  userId,
  branch,
  semester,
}: ExamTimetableBuilderProps) {
  const router = useRouter();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [streak, setStreak] = useState(0);
  const [focusMinutes14d, setFocusMinutes14d] = useState(0);
  const [focusSessions14d, setFocusSessions14d] = useState(0);

  const [papers, setPapers] = useState<ExamPaperConfig[]>([]);
  const [constraints, setConstraints] = useState<TimetableConstraints>(DEFAULT_CONSTRAINTS);
  const [savedTimetable, setSavedTimetable] = useState<MasterExamTimetable | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishedNotes, setPublishedNotes] = useState<{ id: string; subject: string; title: string }[]>([]);

  // Quick add custom subject state
  const [customName, setCustomName] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [customNature, setCustomNature] = useState<SubjectNature>('numerical');

  // Subscribe to curriculum + focus + stats + saved exam timetable
  useEffect(() => {
    if (!userId) return;

    const unsubCurriculum = subscribeCurriculumProgress(userId, branch, semester, setSubjects);
    const unsubStats = subscribeStudyStats(userId, (stats) => {
      setStreak(stats.streak || 0);
    });

    const focusQ = query(
      collection(db, 'users', userId, 'activity'),
      where('type', '==', 'focus_session')
    );
    const unsubFocus = onSnapshot(focusQ, (snap) => {
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      let totalMins = 0;
      let count = 0;
      snap.docs.forEach((d) => {
        const data = d.data() as {
          mode?: string;
          durationMinutes?: number;
          timestamp?: { seconds?: number };
        };
        if ((data.mode || 'study') !== 'study') return;
        const tsMs = data.timestamp?.seconds ? data.timestamp.seconds * 1000 : Date.now();
        if (tsMs >= cutoff) {
          totalMins += Number(data.durationMinutes || 25);
          count += 1;
        }
      });
      setFocusMinutes14d(totalMins);
      setFocusSessions14d(count);
    });

    const unsubTimetable = onSnapshot(
      doc(db, 'users', userId, 'examTimetables', 'active'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as MasterExamTimetable;
          setSavedTimetable(data);
          if (Array.isArray(data.papers) && data.papers.length > 0) {
            setPapers(data.papers);
          }
          if (data.constraints) {
            setConstraints(data.constraints);
          }
        }
      },
      (err) => {
        console.error('Failed to load exam timetable:', err);
      }
    );

    void getDocs(
      query(collection(db, 'notes'), where('status', '==', 'published'), limit(100))
    )
      .then((snap) => {
        setPublishedNotes(
          snap.docs.map((d) => {
            const data = d.data() as { subject?: string; title?: string };
            return {
              id: d.id,
              subject: (data.subject || '').toLowerCase(),
              title: (data.title || '').toLowerCase(),
            };
          })
        );
      })
      .catch(() => {});

    return () => {
      unsubCurriculum();
      unsubStats();
      unsubFocus();
      unsubTimetable();
    };
  }, [userId, branch, semester]);

  const telemetry = useMemo(() => {
    const overallPrepScore =
      subjects.length > 0
        ? Math.round(subjects.reduce((acc, s) => acc + s.progress, 0) / subjects.length)
        : 0;
    let quizCount = 0;
    let quizSum = 0;
    subjects.forEach((s) =>
      s.units.forEach((u) => {
        if (u.quizzesTaken > 0) {
          quizCount += 1;
          quizSum += u.bestQuizScore;
        }
      })
    );
    const overallAvgQuizOutOf5 = quizCount > 0 ? Number((quizSum / quizCount).toFixed(1)) : 0;

    return {
      focusMinutesLast14Days: focusMinutes14d,
      focusSessionsLast14Days: focusSessions14d,
      streak,
      subjects,
      overallAvgQuizOutOf5,
      overallPrepScore,
    };
  }, [subjects, focusMinutes14d, focusSessions14d, streak]);

  // Seed papers automatically from curriculum on first visit if no saved timetable yet
  const displayPapers = useMemo(() => {
    if (papers.length > 0) return papers;
    if (subjects.length > 0) {
      return buildPapersFromTelemetry(subjects, telemetry);
    }
    return [];
  }, [papers, subjects, telemetry]);

  const handleImportCurriculum = () => {
    if (subjects.length === 0) {
      toast.error('No curriculum subjects found for your semester yet.');
      return;
    }
    const merged = buildPapersFromTelemetry(subjects, telemetry, displayPapers);
    setPapers(merged);
    toast.success(`Synced ${merged.length} subjects with live readiness scores!`);
  };

  const handleAutoTagNature = () => {
    const updated = displayPapers.map((p) => ({
      ...p,
      nature: classifySubjectNature(p.name),
    }));
    setPapers(updated);
    toast.success('Auto-classified subjects into Numerical, Hybrid, and Theoretical.');
  };

  const handleAddCustomPaper = () => {
    const name = customName.trim();
    if (!name || !customDate) {
      toast.error('Enter subject name and exam date.');
      return;
    }
    const newPaper: ExamPaperConfig = {
      id: `custom_${Date.now().toString(36)}`,
      name,
      examDate: customDate,
      slot: 'morning',
      nature: customNature,
      readinessPercent: 50,
      riskLevel: 'Moderate Risk',
      weakUnits: [],
    };
    setPapers([...displayPapers, newPaper]);
    setCustomName('');
    setCustomDate('');
    toast.success(`Added "${name}" to exam schedule.`);
  };

  const updatePaper = (id: string, patch: Partial<ExamPaperConfig>) => {
    setPapers(displayPapers.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removePaper = (id: string) => {
    setPapers(displayPapers.filter((p) => p.id !== id));
  };

  const handleGenerateTimetable = async (preserveCompleted = false) => {
    const activeList = displayPapers.filter((p) => p.name.trim() && p.examDate);
    if (activeList.length === 0) {
      toast.error('Add at least one subject with an exam date.');
      return;
    }
    const hasFuture = activeList.some((p) => (getLocalDaysRemaining(p.examDate) ?? -1) >= 0);
    if (!hasFuture) {
      toast.error('At least one exam date must be today or in the future.');
      return;
    }

    setSaving(true);
    try {
      const built = buildPersonalizedExamTimetable(activeList, constraints);
      if (preserveCompleted && savedTimetable?.completedBlockIds) {
        built.completedBlockIds = savedTimetable.completedBlockIds;
      }
      await setDoc(doc(db, 'users', userId, 'examTimetables', 'active'), built);
      setPapers(activeList);
      toast.success(
        preserveCompleted
          ? 'Timetable rebalanced from today!'
          : `Master timetable ready across ${built.days.length} days!`
      );
    } catch (err) {
      console.error('Failed to save master timetable:', err);
      toast.error('Could not save timetable. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBlock = async (blockId: string) => {
    if (!savedTimetable) return;
    const prevIds = savedTimetable.completedBlockIds || [];
    const nextIds = prevIds.includes(blockId)
      ? prevIds.filter((id) => id !== blockId)
      : [...prevIds, blockId];

    setSavedTimetable({ ...savedTimetable, completedBlockIds: nextIds });
    try {
      await setDoc(
        doc(db, 'users', userId, 'examTimetables', 'active'),
        { completedBlockIds: nextIds },
        { merge: true }
      );
    } catch (err) {
      console.error('Failed to update block progress:', err);
      toast.error('Could not save progress.');
    }
  };

  const paperHoursSummary = useMemo(() => {
    if (!savedTimetable) return [];
    const hoursMap = new Map<string, number>();
    savedTimetable.days.forEach((d) =>
      d.blocks.forEach((b) => {
        hoursMap.set(b.paperId, (hoursMap.get(b.paperId) || 0) + b.hours);
      })
    );
    return savedTimetable.papers.map((p) => ({
      paper: p,
      hours: Number((hoursMap.get(p.id) || 0).toFixed(1)),
      daysLeft: getLocalDaysRemaining(p.examDate),
    }));
  }, [savedTimetable]);

  const totalBlocks =
    savedTimetable?.days.reduce((acc, d) => acc + d.blocks.length, 0) || 0;
  const completedCount = savedTimetable?.completedBlockIds?.length || 0;
  const completionPct =
    totalBlocks > 0 ? Math.round((completedCount / totalBlocks) * 100) : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 5 columns: Exam Constraints & Subject Papers */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        {/* Step 1: Subjects & Exam Dates */}
        <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#141413]">1. Exam Schedule & Nature</h2>
              <p className="text-xs text-[#575752]">
                Auto-pulled readiness + numerical weighting allocates more hours where needed.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleImportCurriculum}
                className="px-2.5 py-1.5 rounded-lg bg-[#F6F6F3] hover:bg-[#ECECE6] text-[#141413] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                title="Sync subjects & readiness from curriculum"
              >
                <RefreshCw size={12} /> Sync
              </button>
              <button
                type="button"
                onClick={handleAutoTagNature}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                title="Auto-tag Numerical / Hybrid / Theoretical"
              >
                <Wand2 size={12} /> Auto-Tag
              </button>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {displayPapers.map((p) => {
              const riskColor =
                p.riskLevel === 'At Risk'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : p.riskLevel === 'Moderate Risk'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200';
              return (
                <div
                  key={p.id}
                  className="p-3 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#141413] truncate">{p.name}</p>
                      <span
                        className={`inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${riskColor}`}
                      >
                        {p.riskLevel} · {p.readinessPercent}% Ready
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePaper(p.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove ${p.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="date"
                      value={p.examDate}
                      onChange={(e) => updatePaper(p.id, { examDate: e.target.value })}
                      className="col-span-1 px-2 h-8 bg-white border border-[#E5E5DF] rounded-lg text-[11px] text-[#141413]"
                    />
                    <select
                      value={p.slot}
                      onChange={(e) => updatePaper(p.id, { slot: e.target.value as ExamSlot })}
                      className="px-2 h-8 bg-white border border-[#E5E5DF] rounded-lg text-[11px] text-[#141413]"
                    >
                      <option value="morning">Morning Paper</option>
                      <option value="afternoon">Afternoon Paper</option>
                    </select>
                    <select
                      value={p.nature}
                      onChange={(e) =>
                        updatePaper(p.id, { nature: e.target.value as SubjectNature })
                      }
                      className="px-2 h-8 bg-white border border-[#E5E5DF] rounded-lg text-[11px] text-[#141413]"
                    >
                      <option value="numerical">Numerical (1.75x)</option>
                      <option value="hybrid">Hybrid (1.25x)</option>
                      <option value="theoretical">Theory (1.0x)</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Custom Subject */}
          <div className="pt-2 border-t border-[#E5E5DF] space-y-2">
            <p className="text-[11px] font-semibold text-[#575752]">Add Custom Paper</p>
            <div className="grid grid-cols-12 gap-2">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Subject name"
                className="col-span-5 px-2.5 h-8 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs"
              />
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="col-span-4 px-2 h-8 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-[11px]"
              />
              <select
                value={customNature}
                onChange={(e) => setCustomNature(e.target.value as SubjectNature)}
                className="col-span-3 px-1.5 h-8 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-[11px]"
              >
                <option value="numerical">Sums</option>
                <option value="hybrid">Hybrid</option>
                <option value="theoretical">Theory</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddCustomPaper}
              className="w-full h-8 rounded-lg border border-dashed border-[#D4D4CC] hover:border-[#141413] text-xs font-semibold text-[#575752] hover:text-[#141413] flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus size={13} /> Add Paper
            </button>
          </div>
        </div>

        {/* Step 2: Daily Study Constraints */}
        <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#141413]">2. Daily Capacity & Constraints</h2>
            <p className="text-xs text-[#575752]">Choose how many subjects to juggle each day.</p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#575752] block">Subjects per Day</label>
            <div className="grid grid-cols-3 gap-2">
              {([1, 2, 3] as SubjectsPerDay[]).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setConstraints({ ...constraints, subjectsPerDay: n })}
                  className={`py-2 px-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                    constraints.subjectsPerDay === n
                      ? 'bg-[#141413] text-white border-[#141413]'
                      : 'bg-[#FBFBF9] text-[#575752] border-[#E5E5DF] hover:border-[#141413]'
                  }`}
                >
                  {n} {n === 1 ? 'Subject' : 'Subjects'}
                  <span className="block text-[10px] font-normal opacity-80">
                    {n === 1 ? 'Deep Focus' : n === 2 ? 'Balanced' : 'Sprint'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#575752] block">
                Weekday Hours ({constraints.weekdayHours}h)
              </label>
              <input
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={constraints.weekdayHours}
                onChange={(e) =>
                  setConstraints({ ...constraints, weekdayHours: Number(e.target.value) })
                }
                className="w-full accent-[#141413]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#575752] block">
                Weekend / Leave ({constraints.weekendHours}h)
              </label>
              <input
                type="range"
                min={2}
                max={14}
                step={0.5}
                value={constraints.weekendHours}
                onChange={(e) =>
                  setConstraints({ ...constraints, weekendHours: Number(e.target.value) })
                }
                className="w-full accent-[#141413]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#575752] block">
              Preferred Session Style
            </label>
            <select
              value={constraints.sessionStyle}
              onChange={(e) =>
                setConstraints({ ...constraints, sessionStyle: e.target.value as SessionStyle })
              }
              className="w-full h-9 px-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs font-medium text-[#141413]"
            >
              <option value="morning-heavy">Morning = Numericals · Evening = Theory</option>
              <option value="balanced">Balanced Split Across Day</option>
              <option value="night-theory">Afternoon = Numericals · Night = Theory/Flashcards</option>
            </select>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(constraints.mvpMode)}
              onChange={(e) =>
                setConstraints({ ...constraints, mvpMode: e.target.checked })
              }
              className="mt-0.5 accent-[#141413] cursor-pointer"
            />
            <div className="min-w-0">
              <span className="text-xs font-bold text-[#141413] block">
                Minimum Viable Pass (80/20 Crunch Mode)
              </span>
              <span className="text-[11px] text-[#575752] leading-snug block">
                When &lt;3 days remain, focuses strictly on top 20% High-Yield PYQs covering 80% marks.
              </span>
            </div>
          </label>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleGenerateTimetable(false)}
              className="flex-1 h-10 bg-[#141413] hover:bg-[#272725] text-white font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles size={14} />
              {saving ? 'Building...' : 'Build Personalized Timetable'}
            </button>
            {savedTimetable && savedTimetable.days.length > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleGenerateTimetable(true)}
                className="h-10 px-3 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-semibold rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                title="Missed 1-2 days? Recalculates remaining days from today while preserving checked tasks"
              >
                <AlertTriangle size={13} /> Behind Schedule? Rebalance Now
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right 7 columns: Master Timetable Output */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        {savedTimetable && savedTimetable.days.length > 0 ? (
          <>
            {/* Summary Header */}
            <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#1D4ED8]">
                    Master Exam Timetable
                  </span>
                  <h2 className="text-xl font-bold text-[#141413]">
                    {savedTimetable.papers.length} Papers · {savedTimetable.days.length} Days Scheduled
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                  {completionPct}% Complete ({completedCount}/{totalBlocks})
                </span>
              </div>

              {/* Per-Paper Allocated Hours & Calming Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {paperHoursSummary.map(({ paper, hours, daysLeft }) => {
                  const targetHours = Math.round(
                    NATURE_WEIGHT[paper.nature] * (1 + (100 - paper.readinessPercent) / 100) * 5
                  );
                  const needsExtra = hours < targetHours;
                  return (
                    <div
                      key={paper.id}
                      className="p-2.5 rounded-xl bg-[#FBFBF9] border border-[#E5E5DF] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#141413] truncate">{paper.name}</p>
                        <p className="text-[10px] text-[#575752]">
                          {NATURE_LABEL[paper.nature]} ·{' '}
                          {daysLeft === null
                            ? paper.examDate
                            : daysLeft === 0
                            ? 'Exam Today'
                            : daysLeft === 1
                            ? 'Exam Tomorrow'
                            : `${daysLeft}d left`}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#E5E5DF] text-xs font-bold text-[#1D4ED8]">
                          {hours}h
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            needsExtra
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {needsExtra ? 'Needs +1 hr/day' : 'On Track'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Exam Readiness Heatmap Calendar */}
              <div className="pt-2 border-t border-[#F0F0EA] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#141413]">
                    Exam Readiness Heatmap
                  </span>
                  <span className="text-[10px] text-[#8A8A83]">
                    Color intensity = daily study load
                  </span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                  {savedTimetable.days.slice(0, 21).map((day) => {
                    const hasExam = day.examsToday.length > 0;
                    const intensityClass = hasExam
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : day.totalHours >= 7
                      ? 'bg-indigo-600 border-indigo-700 text-white'
                      : day.totalHours >= 4
                      ? 'bg-indigo-100 border-indigo-200 text-indigo-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900';
                    return (
                      <div
                        key={`heat_${day.date}`}
                        title={`${day.date}: ${day.totalHours}h — ${day.blocks
                          .map((b) => `${b.subjectName} (${b.hours}h)`)
                          .join(', ')}`}
                        className={`p-1.5 rounded-lg border text-center ${intensityClass}`}
                      >
                        <div className="text-[9px] font-mono opacity-80">
                          {day.date.slice(5)}
                        </div>
                        <div className="text-[11px] font-bold">
                          {hasExam ? 'EXAM' : `${day.totalHours}h`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Day-by-Day Schedule */}
            <div className="space-y-4">
              {savedTimetable.days.map((day) => (
                <div
                  key={day.date}
                  className="bg-white border border-[#E5E5DF] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F0F0EA]">
                    <div className="flex items-center gap-2">
                      <Calendar size={14} className="text-[#1D4ED8]" />
                      <span className="text-sm font-bold text-[#141413]">
                        Day {day.dayIndex} · {day.date}
                      </span>
                      {day.isWeekend && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                          Weekend / Study Leave
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-mono text-[#575752] flex items-center gap-1">
                      <Clock size={12} /> {day.totalHours}h planned
                    </span>
                  </div>

                  {day.examsToday.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {day.examsToday.map((ex, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Flame size={12} /> EXAM TODAY ({ex.slot}): {ex.name}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    {day.blocks.map((block) => {
                      const done = (savedTimetable.completedBlockIds || []).includes(block.id);
                      return (
                        <div
                          key={block.id}
                          className={`p-3 rounded-xl border flex items-start justify-between gap-3 transition-all ${
                            done
                              ? 'bg-slate-50 border-slate-200 opacity-70'
                              : block.isNightBeforeLock
                              ? 'bg-amber-50/60 border-amber-200'
                              : 'bg-white border-[#E5E5DF]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleBlock(block.id)}
                            className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <div
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border ${
                                done
                                  ? 'bg-[#141413] border-[#141413] text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {done && <Check size={12} />}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-xs font-bold ${
                                    done ? 'line-through text-slate-400' : 'text-[#141413]'
                                  }`}
                                >
                                  {block.subjectName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-[#F6F6F3] text-[#575752] text-[10px] font-semibold">
                                  {block.hours}h · {block.timeLabel}
                                </span>
                                {block.isNightBeforeLock && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                    Night-Before Lock
                                  </span>
                                )}
                                {block.isMvpMode && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                    80/20 MVP
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#575752] leading-relaxed">
                                {block.task}
                              </p>
                              <p className="text-[10px] font-mono text-[#8A8A83]">
                                {block.focusHint}
                              </p>
                            </div>
                          </button>

                          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const targetSub = block.subjectName.toLowerCase();
                                const matched = publishedNotes.find(
                                  (n) =>
                                    n.subject.includes(targetSub) ||
                                    targetSub.includes(n.subject) ||
                                    n.title.includes(targetSub)
                                );
                                router.push(
                                  matched ? `/dashboard/viewer?noteId=${matched.id}` : '/dashboard/ai'
                                );
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              title="Open matching notes in Viewer + AI Tutor"
                            >
                              <BookOpen size={12} /> Notes
                            </button>
                            <button
                              type="button"
                              onClick={() => router.push('/dashboard/focus')}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F6F6F3] hover:bg-[#ECECE6] text-[#141413] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              title="Start Pomodoro for this block in Focus Space"
                            >
                              <Timer size={12} /> Focus
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="bg-white border border-[#E5E5DF] rounded-2xl p-12 text-center flex flex-col items-center justify-center gap-3 min-h-[380px]">
            <Calendar size={34} className="text-slate-300" />
            <h3 className="text-base font-bold text-[#141413]">
              Build Your Personalized Exam Timetable
            </h3>
            <p className="text-xs text-[#575752] max-w-md">
              Verify your paper dates and subject nature (Numerical vs. Theoretical) on the left,
              pick 1, 2, or 3 subjects per day, and click{' '}
              <span className="font-semibold">Build Personalized Timetable</span>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
