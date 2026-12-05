"use client";

import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Subject } from '@/lib/curriculumData';

export interface AnalyticsActivityRecord {
  id: string;
  type?: string;
  mode?: string;
  durationMinutes?: number;
  scoreOutOf5?: number;
  percent?: number;
  subject?: string;
  timestamp?: { seconds?: number };
}

interface StudyAnalyticsChartsProps {
  activities: AnalyticsActivityRecord[];
  subjects: Subject[];
}

export default function StudyAnalyticsCharts({
  activities,
  subjects,
}: StudyAnalyticsChartsProps) {
  const weeklyHoursData = useMemo(() => {
    const days: Array<{ key: string; label: string; hours: number }> = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const label = d.toLocaleDateString(undefined, { weekday: 'short' });
      days.push({ key, label, hours: 0 });
    }

    const dayMap = new Map(days.map((item) => [item.key, item]));

    activities.forEach((act) => {
      if (act.type !== 'focus_session' || (act.mode || 'study') !== 'study') return;
      const ms = act.timestamp?.seconds ? act.timestamp.seconds * 1000 : today.getTime();
      const d = new Date(ms);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const bucket = dayMap.get(key);
      if (bucket) {
        bucket.hours = Number((bucket.hours + Number(act.durationMinutes || 25) / 60).toFixed(2));
      }
    });

    return days;
  }, [activities]);

  const subjectMasteryData = useMemo(() => {
    return subjects.slice(0, 8).map((s) => ({
      subject: s.code || s.name.slice(0, 10),
      fullName: s.name,
      mastery: Math.min(100, Math.max(0, s.progress || 0)),
    }));
  }, [subjects]);

  const quizTrendData = useMemo(() => {
    const quizItems = activities
      .filter((a) => a.type === 'quiz_result')
      .slice()
      .sort((a, b) => (a.timestamp?.seconds || 0) - (b.timestamp?.seconds || 0))
      .slice(-12);

    return quizItems.map((item, idx) => {
      const pct =
        typeof item.percent === 'number'
          ? item.percent
          : Math.round((Number(item.scoreOutOf5 || 0) / 5) * 100);
      return {
        label: item.subject ? item.subject.slice(0, 10) : `Quiz ${idx + 1}`,
        score: pct,
      };
    });
  }, [activities]);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* 1. Weekly Study Hours Bar Chart */}
      <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#1D4ED8] block">
            Focus Space
          </span>
          <h3 className="text-sm font-bold text-[#141413]">Weekly Study Hours</h3>
        </div>
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeklyHoursData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E5DF" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#575752' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#8A8A83' }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E5E5DF',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="hours" name="Hours" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 2. Subject Mastery Radar Chart */}
      <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#15803D] block">
            Curriculum
          </span>
          <h3 className="text-sm font-bold text-[#141413]">Subject Mastery (%)</h3>
        </div>
        <div className="h-52 w-full">
          {subjectMasteryData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={subjectMasteryData} outerRadius="72%">
                <PolarGrid stroke="#E5E5DF" />
                <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10, fill: '#575752' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E5E5DF',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Radar
                  name="Mastery %"
                  dataKey="mastery"
                  stroke="#15803D"
                  fill="#15803D"
                  fillOpacity={0.25}
                />
              </RadarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-[#8A8A83]">
              Complete units to map subject mastery
            </div>
          )}
        </div>
      </div>

      {/* 3. Quiz & Mock-Exam Score Trend */}
      <div className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#B45309] block">
            Assessments
          </span>
          <h3 className="text-sm font-bold text-[#141413]">Quiz &amp; Mock-Exam Trend</h3>
        </div>
        <div className="h-52 w-full">
          {quizTrendData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={quizTrendData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E5DF" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#575752' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#8A8A83' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E5E5DF',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="score"
                  name="Score %"
                  stroke="#D97706"
                  fill="#FDE68A"
                  fillOpacity={0.55}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-center px-4 text-xs text-[#8A8A83]">
              Complete a PDF Study Studio quiz or mock exam to plot score trends
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
