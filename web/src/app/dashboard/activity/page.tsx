"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import { db } from '@/lib/firebase';
import { doc, collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { subscribeCurriculumProgress, subscribeStudyStats, Subject } from '@/lib/curriculumData';
import StudyAnalyticsCharts from '@/components/StudyAnalyticsCharts';
import { Clock, Flame, Timer, Award, BookOpen, Loader2, CheckCircle2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

interface ActivityItem {
  id: string;
  type: string;
  mode?: string;
  durationMinutes?: number;
  scoreOutOf5?: number;
  percent?: number;
  subject?: string;
  timestamp?: { seconds: number };
}

export default function ActivityPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(true);
  const [streak, setStreak] = useState(0);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/auth');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;

    let unsubCurriculum: (() => void) | undefined;
    let activeKey = '';

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (userDoc) => {
        if (userDoc.exists()) {
          const data = userDoc.data();
          const branch = String(data.branch || 'cse').toLowerCase();
          const semester = String(data.semester || '1');
          const nextKey = `${branch}_${semester}`;
          if (nextKey !== activeKey) {
            activeKey = nextKey;
            if (unsubCurriculum) unsubCurriculum();
            unsubCurriculum = subscribeCurriculumProgress(user.uid, branch, semester, setSubjects);
          }
        }
      },
      (err) => {
        console.error('Error listening to user profile on activity page:', err);
      }
    );

    const unsubStats = subscribeStudyStats(user.uid, (stats) => {
      setStreak(stats.streak || 0);
    });

    const q = query(
      collection(db, 'users', user.uid, 'activity'),
      orderBy('timestamp', 'desc'),
      limit(60)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ActivityItem, 'id'>),
        }));
        setActivities(items);
        setLoadingActivities(false);
      },
      (err) => {
        console.error('Error fetching activity logs:', err);
        setLoadingActivities(false);
      }
    );

    return () => {
      unsubUser();
      if (unsubCurriculum) unsubCurriculum();
      unsubStats();
      unsubscribe();
    };
  }, [user]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const totalFocusMinutes = activities.reduce(
    (sum, item) => sum + (item.type === 'focus_session' && item.mode === 'study' ? item.durationMinutes || 0 : 0),
    0
  );
  const completedModules = subjects.reduce(
    (sum, s) => sum + s.units.filter((u) => u.confidence >= 60).length,
    0
  );

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-5xl mx-auto w-full flex flex-col gap-6">
        <header className="pb-5 border-b border-[#E5E5DF]">
          <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
            Telemetry &amp; Habits
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight mt-0.5">Study Activity</h1>
          <p className="text-sm text-[#575752] mt-0.5">
            Track your focus sessions, streaks, and curriculum milestones.
          </p>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center shrink-0">
              <Flame size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">
                Current Streak
              </span>
              <span className="text-xl font-bold text-[#141413] tabular-nums">{streak} Days</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#1D4ED8] flex items-center justify-center shrink-0">
              <Timer size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">
                Focus Time Logged
              </span>
              <span className="text-xl font-bold text-[#141413] tabular-nums">{totalFocusMinutes} mins</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0">
              <Award size={18} />
            </div>
            <div>
              <span className="text-[11px] font-medium text-[#8A8A83] block">
                Modules Mastered
              </span>
              <span className="text-xl font-bold text-[#141413] tabular-nums">{completedModules} Units</span>
            </div>
          </div>
        </section>

        <StudyAnalyticsCharts activities={activities} subjects={subjects} />

        <section className="bg-white rounded-3xl border border-[#F1F5F9] shadow-sm p-6 lg:p-8">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-base font-bold text-[#1E293B] flex items-center gap-2">
              <Clock size={18} className="text-indigo-600" />
              Recent Focus &amp; Study Logs
            </h2>
            <button
              onClick={() => router.push('/dashboard/focus')}
              className="px-4 py-2 bg-[#1E293B] text-white text-xs font-bold rounded-xl hover:bg-black transition-all cursor-pointer"
            >
              Start Focus Session
            </button>
          </div>

          {loadingActivities ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-slate-300" size={32} />
            </div>
          ) : activities.length > 0 ? (
            <div className="space-y-3">
              {activities.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl border border-slate-100 bg-slate-50/50 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                      <CheckCircle2 size={18} />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-[#1E293B]">
                        {item.type === 'quiz_result'
                          ? `Completed Quiz / Exam (${item.subject || 'Course'})`
                          : item.mode === 'study'
                          ? 'Completed Pomodoro Focus Session'
                          : item.mode === 'short'
                          ? 'Short Break Completed'
                          : 'Long Break Completed'}
                      </p>
                      <p className="text-xs text-[#64748B] font-medium">
                        {item.type === 'quiz_result'
                          ? `Score: ${item.percent ?? Math.round(((item.scoreOutOf5 || 0) / 5) * 100)}% (${item.scoreOutOf5 || 0}/5)`
                          : `Duration: ${item.durationMinutes || 25} minutes`}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-400 shrink-0">
                    {item.timestamp?.seconds
                      ? `${formatDistanceToNow(new Date(item.timestamp.seconds * 1000))} ago`
                      : 'Just now'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-14 text-center flex flex-col items-center gap-3 border-2 border-dashed border-slate-200 rounded-2xl">
              <BookOpen size={32} className="text-slate-300" />
              <p className="text-sm font-bold text-slate-500">No study sessions logged yet</p>
              <p className="text-xs text-slate-400 max-w-sm">
                Complete a session in Focus Space to record your study activity here.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
