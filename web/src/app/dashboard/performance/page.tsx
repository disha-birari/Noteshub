"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  Subject,
  subscribeCurriculumProgress,
  subscribeStudyStats,
} from '@/lib/curriculumData';
import {
  buildNoteshubPerformanceSignals,
  generateRecoveryPlanForSubject,
  PERFORMANCE_MODEL_PARAMS,
  PerformanceFeatures,
  predictAllSubjectsReadiness,
  predictStudentPerformance,
  SubjectReadinessPrediction,
} from '@/lib/performancePredictor';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Flame,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react';

export default function PerformancePredictionPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();

  const [branch, setBranch] = useState('cse');
  const [semester, setSemester] = useState('1');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [streak, setStreak] = useState(0);
  const [focusMinutes14d, setFocusMinutes14d] = useState(0);
  const [focusSessions14d, setFocusSessions14d] = useState(0);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);

  const [simulatorOverrides, setSimulatorOverrides] = useState<Partial<PerformanceFeatures> | null>(null);
  const [generatingSubjectId, setGeneratingSubjectId] = useState<string | null>(null);
  const [generatingAllRisk, setGeneratingAllRisk] = useState(false);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;
    let unsubCurriculum: (() => void) | undefined;
    let activeKey = '';

    const unsubUser = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      const data = snap.exists() ? (snap.data() as { branch?: string; semester?: string }) : {};
      const nextBranch = (data.branch || 'cse').toLowerCase();
      const nextSem = String(data.semester || '1');
      setBranch(nextBranch);
      setSemester(nextSem);

      const key = `${nextBranch}_${nextSem}`;
      if (key !== activeKey) {
        activeKey = key;
        unsubCurriculum?.();
        unsubCurriculum = subscribeCurriculumProgress(user.uid, nextBranch, nextSem, setSubjects);
      }
      setLoadingTelemetry(false);
    });

    const unsubStats = subscribeStudyStats(user.uid, (stats) => {
      setStreak(stats.streak || 0);
    });

    const focusQ = query(
      collection(db, 'users', user.uid, 'activity'),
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

    return () => {
      unsubUser();
      unsubCurriculum?.();
      unsubStats();
      unsubFocus();
    };
  }, [user, mounted]);

  const overallPrepScore = useMemo(() => {
    if (subjects.length === 0) return 0;
    return Math.round(subjects.reduce((acc, s) => acc + s.progress, 0) / subjects.length);
  }, [subjects]);

  const overallAvgQuizOutOf5 = useMemo(() => {
    let total = 0;
    let sum = 0;
    subjects.forEach((s) =>
      s.units.forEach((u) => {
        if (u.quizzesTaken > 0) {
          total += 1;
          sum += u.bestQuizScore;
        }
      })
    );
    return total > 0 ? Number((sum / total).toFixed(1)) : 0;
  }, [subjects]);

  const telemetry = useMemo(
    () => ({
      focusMinutesLast14Days: focusMinutes14d,
      focusSessionsLast14Days: focusSessions14d,
      streak,
      subjects,
      overallAvgQuizOutOf5,
      overallPrepScore,
    }),
    [focusMinutes14d, focusSessions14d, streak, subjects, overallAvgQuizOutOf5, overallPrepScore]
  );

  const liveSignals = useMemo(() => buildNoteshubPerformanceSignals(telemetry), [telemetry]);
  const activeFeatures: PerformanceFeatures = useMemo(
    () => ({ ...liveSignals, ...(simulatorOverrides || {}) }),
    [liveSignals, simulatorOverrides]
  );

  const overallPrediction = useMemo(
    () => predictStudentPerformance(activeFeatures),
    [activeFeatures]
  );
  const liveOnlyPrediction = useMemo(
    () => predictStudentPerformance(liveSignals),
    [liveSignals]
  );
  const subjectPredictions = useMemo(
    () => predictAllSubjectsReadiness(telemetry),
    [telemetry]
  );
  const atRiskSubjects = useMemo(
    () => subjectPredictions.filter((sp) => sp.isAtRisk),
    [subjectPredictions]
  );

  const handleGenerateRecovery = async (sp: SubjectReadinessPrediction) => {
    if (!user || generatingSubjectId) return;
    setGeneratingSubjectId(sp.subject.id);
    try {
      const res = await generateRecoveryPlanForSubject({
        userId: user.uid,
        branch,
        semester,
        subjectPrediction: sp,
        daysRemaining: 10,
      });
      toast.success(`Recovery plan "${res.subjectLabel}" saved to Study Planner!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate recovery plan.');
    } finally {
      setGeneratingSubjectId(null);
    }
  };

  const handleGenerateAllAtRisk = async () => {
    if (!user || atRiskSubjects.length === 0 || generatingAllRisk) return;
    setGeneratingAllRisk(true);
    try {
      for (const sp of atRiskSubjects.slice(0, 4)) {
        await generateRecoveryPlanForSubject({
          userId: user.uid,
          branch,
          semester,
          subjectPrediction: sp,
          daysRemaining: 10,
        });
      }
      toast.success(
        `Generated ${Math.min(4, atRiskSubjects.length)} recovery roadmap(s) in Study Planner!`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not generate recovery plans.');
    } finally {
      setGeneratingAllRisk(false);
    }
  };

  if (!mounted || loading || !user || loadingTelemetry) {
    return (
      <div className="min-h-screen bg-[#F6F6F3] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#141413]" size={36} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full flex flex-col gap-6">
        {/* Header */}
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Logistic Regression Readiness Model
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              Performance Prediction
            </h1>
            <p className="text-sm text-[#575752]">
              Live Pass/Fail readiness powered by Focus Space hours, unit confidence, quiz scores, and study streak.
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.push('/dashboard/planner')}
            className="h-10 px-4 bg-white border border-[#E5E5DF] hover:border-[#141413] rounded-lg text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <CalendarRange size={14} /> Open Study Planner
          </button>
        </header>

        {/* Live Signals Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-[#E5E5DF] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <Timer size={16} />
            </div>
            <div>
              <span className="text-[11px] text-[#8A8A83] block">Focus Space (14d)</span>
              <span className="text-base font-bold text-[#141413] tabular-nums">
                {(focusMinutes14d / 60).toFixed(1)} hrs ({focusSessions14d}x)
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E5E5DF] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#ECFDF5] text-[#15803D] flex items-center justify-center shrink-0">
              <CheckCircle2 size={16} />
            </div>
            <div>
              <span className="text-[11px] text-[#8A8A83] block">Unit Confidence</span>
              <span className="text-base font-bold text-[#141413] tabular-nums">
                {overallPrepScore}% Avg
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E5E5DF] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#F1F1EC] text-[#141413] flex items-center justify-center shrink-0">
              <Activity size={16} />
            </div>
            <div>
              <span className="text-[11px] text-[#8A8A83] block">Studio Quiz Avg</span>
              <span className="text-base font-bold text-[#141413] tabular-nums">
                {overallAvgQuizOutOf5} / 5
              </span>
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E5E5DF] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#FFFBEB] text-[#B45309] flex items-center justify-center shrink-0">
              <Flame size={16} />
            </div>
            <div>
              <span className="text-[11px] text-[#8A8A83] block">Active Streak</span>
              <span className="text-base font-bold text-[#141413] tabular-nums">
                {streak} {streak === 1 ? 'Day' : 'Days'}
              </span>
            </div>
          </div>
        </section>

        {/* Prediction Overview + Interactive Simulator */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Prediction Card */}
          <div className="lg:col-span-5 bg-white p-6 rounded-xl border border-[#E5E5DF] flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8A8A83]">
                  {simulatorOverrides ? 'Simulated Prediction' : 'Live Telemetry Prediction'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                    overallPrediction.riskLevel === 'On Track'
                      ? 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]'
                      : overallPrediction.riskLevel === 'Moderate Risk'
                      ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                      : 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                  }`}
                >
                  {overallPrediction.riskLevel}
                </span>
              </div>

              <div className="flex items-baseline gap-3">
                <span className="text-4xl font-bold text-[#141413] tabular-nums">
                  {overallPrediction.passPercent}%
                </span>
                <span className="text-sm font-semibold text-[#575752]">
                  Predicted Pass Probability ({overallPrediction.prediction})
                </span>
              </div>

              <div className="h-2.5 bg-[#F1F1EC] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    overallPrediction.riskLevel === 'On Track'
                      ? 'bg-[#15803D]'
                      : overallPrediction.riskLevel === 'Moderate Risk'
                      ? 'bg-[#D97706]'
                      : 'bg-[#BE123C]'
                  }`}
                  style={{ width: `${overallPrediction.passPercent}%` }}
                />
              </div>

              {simulatorOverrides && (
                <p className="text-xs text-[#575752]">
                  Live baseline without simulation:{' '}
                  <strong className="text-[#141413]">{liveOnlyPrediction.passPercent}%</strong> (
                  {liveOnlyPrediction.prediction})
                </p>
              )}
            </div>

            {/* Feature Impact */}
            <div className="space-y-2.5 pt-3 border-t border-[#E5E5DF]">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#8A8A83] block">
                Model Weight Contributions
              </span>
              {overallPrediction.contributions.map((c) => {
                const positive = c.contribution >= 0;
                const widthPct = Math.min(100, Math.round(Math.abs(c.contribution) * 65));
                return (
                  <div key={c.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#141413]">{c.label}</span>
                      <span
                        className={`font-mono ${
                          positive ? 'text-[#15803D]' : 'text-[#BE123C]'
                        }`}
                      >
                        {positive ? '+' : ''}
                        {c.contribution.toFixed(2)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#F1F1EC] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          positive ? 'bg-[#1D4ED8]' : 'bg-[#BE123C]'
                        }`}
                        style={{ width: `${Math.max(4, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {overallPrediction.recommendations.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#FBFBF9] border border-[#E5E5DF] space-y-1.5">
                <span className="text-[11px] font-semibold text-[#141413] block">
                  Key Levers to Improve Readiness
                </span>
                {overallPrediction.recommendations.slice(0, 3).map((rec, i) => (
                  <p key={i} className="text-xs text-[#575752] leading-relaxed">
                    • {rec}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* What-If Sliders */}
          <div className="lg:col-span-7 bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5DF] pb-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-[#1D4ED8]" />
                <div>
                  <h2 className="text-sm font-bold text-[#141413]">What-If Score Simulator</h2>
                  <p className="text-xs text-[#575752]">
                    Adjust live Noteshub inputs to test how extra study hours or quiz scores change Pass %.
                  </p>
                </div>
              </div>
              {simulatorOverrides && (
                <button
                  type="button"
                  onClick={() => setSimulatorOverrides(null)}
                  className="px-3 py-1.5 rounded-lg border border-[#E5E5DF] text-xs font-semibold text-[#141413] hover:bg-[#F1F1EC] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={12} /> Reset to Live
                </button>
              )}
            </div>

            <div className="space-y-4">
              {(
                [
                  { key: 'attendance', min: 0, max: 100, step: 1, suffix: '%' },
                  { key: 'internal_marks', min: 0, max: 100, step: 1, suffix: '%' },
                  { key: 'study_hours', min: 0, max: 12, step: 0.25, suffix: ' hrs/day' },
                  { key: 'previous_performance', min: 0, max: 100, step: 1, suffix: '%' },
                  { key: 'assignment_score', min: 0, max: 100, step: 1, suffix: '%' },
                ] as const
              ).map((slider) => {
                const value = activeFeatures[slider.key];
                return (
                  <div key={slider.key} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#141413]">
                        {PERFORMANCE_MODEL_PARAMS.featureLabels[slider.key]}
                      </span>
                      <span className="font-mono text-[#1D4ED8] font-semibold">
                        {value}
                        {slider.suffix}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      step={slider.step}
                      value={value}
                      onChange={(e) =>
                        setSimulatorOverrides((prev) => ({
                          ...(prev || {}),
                          [slider.key]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#1D4ED8] cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Per-Subject Readiness & AI Recovery Planner */}
        <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E5DF] pb-4">
            <div>
              <h2 className="text-base font-bold text-[#141413]">
                Subject Readiness &amp; At-Risk Recovery
              </h2>
              <p className="text-xs text-[#575752]">
                Evaluated for {branch.toUpperCase()} · Semester {semester}. Generate targeted recovery plans directly into AI Study Planner.
              </p>
            </div>
            {atRiskSubjects.length > 0 && (
              <button
                type="button"
                disabled={generatingAllRisk}
                onClick={() => void handleGenerateAllAtRisk()}
                className="h-9 px-4 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {generatingAllRisk ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Generating Plans...
                  </>
                ) : (
                  <>
                    <Sparkles size={13} /> Auto-Generate Recovery Plans ({atRiskSubjects.length})
                  </>
                )}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subjectPredictions.map((sp) => {
              const isBusy = generatingSubjectId === sp.subject.id;
              return (
                <div
                  key={sp.subject.id}
                  className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                    sp.isAtRisk ? 'border-[#FECDD3] bg-[#FFF1F2]/30' : 'border-[#E5E5DF] bg-[#FBFBF9]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11px] font-mono text-[#8A8A83]">{sp.subject.code}</span>
                      <h3 className="text-sm font-bold text-[#141413] truncate">{sp.subject.name}</h3>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                        sp.isAtRisk
                          ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                          : 'bg-[#ECFDF5] text-[#15803D] border border-[#BBF7D0]'
                      }`}
                    >
                      {sp.prediction.passPercent}% Pass
                    </span>
                  </div>

                  {sp.weakSignals.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {sp.weakSignals.map((sig) => (
                        <span
                          key={sig}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#E5E5DF] text-[11px] text-[#575752]"
                        >
                          <AlertTriangle size={10} className="text-[#D97706]" /> {sig}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#15803D] font-medium">All tracked study signals on track.</p>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#E5E5DF]">
                    <span className="text-[11px] text-[#8A8A83]">
                      Confidence: {sp.subject.progress}%
                    </span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleGenerateRecovery(sp)}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <>
                          <Loader2 size={12} className="animate-spin" /> Saving Plan...
                        </>
                      ) : (
                        <>
                          {sp.isAtRisk ? 'Create Recovery Plan' : 'Create Revision Plan'}{' '}
                          <ArrowRight size={12} />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
