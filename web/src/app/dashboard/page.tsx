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
  Bell,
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
  TrendingUp
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import Sidebar from '@/components/Sidebar';
import UploadNoteModal from '@/components/UploadNoteModal';
import SemesterSubjectNotesGrid from '@/components/SemesterSubjectNotesGrid';
import { db } from '@/lib/firebase';
import { doc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { incrementView, subscribeLikedNotes, toggleLike, toggleBookmark } from '@/lib/engagement';
import {
  matchesStructuredNoteSearch,
  matchesSubjectSearch,
} from '@/lib/noteUtils';
import { openProtectedNote } from '@/lib/storage';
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

    return () => {
      unsubUser();
      unsubStats();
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

  const handleResetProgress = async () => {
    if (window.confirm("Are you sure you want to reset your curriculum progress? This will clear all confidence meters.")) {
      const resetList = await resetCurriculumProgress(user.uid, userData?.branch || 'cse', userData?.semester || '1');
      setSubjects(resetList);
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
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      {/* Main Content */}
      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-7xl mx-auto flex flex-col gap-6">

        {/* Premium Header banner */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
          <div className="flex flex-col gap-1">
            <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-600 text-[10px] font-black rounded-full w-fit tracking-wider uppercase">
              STUDENT STUDY PORTAL
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#1E293B] leading-none mt-1">
              Welcome back, {user.displayName?.split(' ')[0] || 'Student'} 👋
            </h1>
            <p className="text-sm text-[#64748B] font-semibold mt-1">
              Here is your engineering preparation dashboard for {userData?.branch?.toUpperCase()} • Semester {userData?.semester}
            </p>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto self-stretch md:self-auto justify-end">
            <div className="relative flex-1 md:flex-initial">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" size={16} />
              <input 
                type="text" 
                placeholder="Search subjects, notes, courses..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 pr-8 py-2 bg-white border border-[#E2E8F0] rounded-xl text-xs outline-none focus:border-[#1E293B] transition-all w-full md:w-64 font-semibold"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button className="w-9 h-9 bg-white border border-[#E2E8F0] rounded-xl flex items-center justify-center text-[#64748B] hover:bg-white hover:border-[#1E293B] transition-all relative">
              <Bell size={18} />
              <div className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full border-2 border-white" />
            </button>
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#E2E8F0] shadow-sm bg-[#E2E8F0]">
              <img 
                src={user.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.email}`} 
                alt="Profile" 
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </header>

        {/* Study Hub Core Metrics Section */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Preparation Meter Card */}
          <div className="bg-white p-5 rounded-3xl border border-[#F1F5F9] shadow-sm flex items-center gap-4 relative overflow-hidden group">
            <div className="absolute -right-6 -bottom-6 w-20 h-20 bg-indigo-50 rounded-full blur-xl group-hover:scale-125 transition-transform" />
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <BarChart2 size={22} className="animate-pulse" />
            </div>
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Preparation Index</span>
              <span className="text-xl font-black text-slate-800 mt-0.5 block">{overallPrepScore}% Ready</span>
              <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${overallPrepScore}%` }} />
              </div>
            </div>
          </div>

          {/* Practice Quizzes Card */}
          <div className="bg-white p-5 rounded-3xl border border-[#F1F5F9] shadow-sm flex items-center gap-4 relative overflow-hidden group">
            <div className="absolute -right-6 -bottom-6 w-20 h-20 bg-emerald-50 rounded-full blur-xl group-hover:scale-125 transition-transform" />
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Award size={22} />
            </div>
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Quizzes Taken</span>
              <span className="text-xl font-black text-slate-800 mt-0.5 block">{totalQuizzes} Exams</span>
              <span className="text-[9px] font-bold text-slate-400 block mt-1">Avg Score: <strong className="text-emerald-600">{avgQuizScore} / 5</strong></span>
            </div>
          </div>

          {/* Exam Blueprints Card */}
          <div className="bg-white p-5 rounded-3xl border border-[#F1F5F9] shadow-sm flex items-center gap-4 relative overflow-hidden group">
            <div className="absolute -right-6 -bottom-6 w-20 h-20 bg-violet-50 rounded-full blur-xl group-hover:scale-125 transition-transform" />
            <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
              <Sparkles size={22} />
            </div>
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">AI Blueprints</span>
              <span className="text-xl font-black text-slate-800 mt-0.5 block">{blueprintsCount} Maps</span>
              <span className="text-[9px] font-bold text-slate-400 block mt-1">Grounded RAG active</span>
            </div>
          </div>

          {/* Streak Card */}
          <div className="bg-white p-5 rounded-3xl border border-[#F1F5F9] shadow-sm flex items-center gap-4 relative overflow-hidden group">
            <div className="absolute -right-6 -bottom-6 w-20 h-20 bg-orange-50 rounded-full blur-xl group-hover:scale-125 transition-transform" />
            <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <Flame size={22} className="animate-bounce" />
            </div>
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Study Streak</span>
              <span className="text-xl font-black text-slate-800 mt-0.5 block">{streak} Days Streak</span>
              <span className="text-[9px] font-bold text-slate-400 block mt-1">Keep it up! ⚡</span>
            </div>
          </div>

        </section>

        {/* Dashboard Sub-Tabs View Toggler */}
        <div className="flex justify-between items-center bg-white p-1.5 rounded-2xl border border-slate-100 shadow-sm mt-2">
          <div className="flex gap-2 w-full sm:w-auto">
            <button 
              onClick={() => setActiveView('tracker')}
              className={`flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeView === 'tracker' 
                  ? 'bg-slate-900 text-white shadow-md' 
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Zap size={14} /> Curriculum Progress Tracker
            </button>
            <button 
              onClick={() => setActiveView('library')}
              className={`flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeView === 'library' 
                  ? 'bg-slate-900 text-white shadow-md' 
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              }`}
            >
              <BookOpen size={14} /> Curated Study Materials
            </button>
          </div>

          {activeView === 'tracker' && (
            <button 
              onClick={handleResetProgress}
              className="hidden sm:block text-[10px] font-black text-red-500 hover:underline uppercase tracking-wider cursor-pointer mr-2"
            >
              Reset Meters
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
                className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
              >
                <input
                  type="text"
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="Add new subject (e.g. Computer Graphics)..."
                  className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={newSubjectCode}
                  onChange={(e) => setNewSubjectCode(e.target.value)}
                  placeholder="Code (optional, e.g. CGR301)"
                  className="sm:w-44 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                />
                <Button
                  type="submit"
                  disabled={addingSubject || !newSubjectName.trim()}
                  className="h-10 px-4 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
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
                        className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden hover:shadow-md transition-shadow"
                      >
                        {/* Subject Accordion Trigger */}
                        <button
                          onClick={() => setExpandedSubject(isExpanded ? null : subject.id)}
                          className="w-full p-6 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
                        >
                          <div className="flex items-center gap-4 flex-1">
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-black tracking-wider ${bgBadge} ${textColor} shrink-0`}>
                              {subject.code}
                            </div>
                            <div className="space-y-0.5">
                              <h3 className="font-bold text-slate-800 text-sm">{subject.name}</h3>
                              <span className="text-[10px] text-slate-400 font-semibold block uppercase">
                                University Standard Curriculum Syllabus
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-6 self-stretch sm:self-auto justify-between border-t sm:border-t-0 border-slate-50 pt-2 sm:pt-0">
                            <div className="flex flex-col items-start sm:items-end justify-center">
                              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Confidence Score</span>
                              <span className={`text-base font-black ${textColor} mt-0.5`}>{subject.progress}% Ready</span>
                            </div>
                            
                            <div className="w-32 h-2 bg-slate-100 rounded-full overflow-hidden hidden md:block">
                              <div className={`h-full ${barColor} rounded-full`} style={{ width: `${subject.progress}%` }} />
                            </div>

                            <div className="w-8 h-8 rounded-lg bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-700">
                              {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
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
                <div className="text-center py-16 bg-white border border-slate-100 rounded-3xl shadow-sm">
                  <BookOpen size={40} className="mx-auto text-slate-300 mb-2 animate-bounce" />
                  <h3 className="font-bold text-slate-700 text-sm">No Curriculum Assigned</h3>
                  <p className="text-xs text-slate-400 max-w-xs mx-auto mt-1">Please complete onboarding to auto-generate your semester syllabus tracker tree.</p>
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
                      <motion.div
                        key={note.id}
                        whileHover={{ y: -3 }}
                        className="bg-white p-5 rounded-3xl border border-[#F1F5F9] shadow-sm hover:shadow-lg hover:border-blue-200 transition-all relative overflow-hidden flex flex-col gap-4 text-left"
                      >
                        <div className="absolute top-0 right-0 p-4">
                          <div className="px-2.5 py-0.5 bg-amber-100 text-amber-700 text-[9px] font-black rounded-full flex items-center gap-1">
                            <Star size={8} fill="currentColor" />
                            PREMIUM
                          </div>
                        </div>
                         
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0">
                            <FileText size={20} />
                          </div>
                          <div>
                            <h3 className="font-bold text-[#1E293B] text-xs leading-tight">{note.title}</h3>
                            <p className="text-[10px] text-[#64748B] font-semibold">{note.subject}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 text-[#94A3B8]">
                          <div className="flex items-center gap-1 text-[10px] font-bold"><Eye size={12} /> {note.views || 0}</div>
                          <div className="flex items-center gap-1 text-[10px] font-bold"><ThumbsUp size={12} /> {note.likes || 0}</div>
                          <div className="flex items-center gap-1 text-[10px] font-bold text-blue-500"><Download size={12} /> {note.downloads || 0}</div>
                        </div>

                        <div className="flex items-center gap-2 mt-2">
                          <button 
                            onClick={() => { incrementView(note.id); void openProtectedNote(note.id, note.url); }}
                            className="flex-1 h-10 bg-[#1E293B] text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-black transition-all cursor-pointer"
                          >
                            <Eye size={14} /> View Note
                          </button>
                          <button 
                            onClick={() => void toggleLike(note.id, user.uid, { ...note })}
                            className={`w-10 h-10 border rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                              likedIds.has(note.id)
                                ? 'border-indigo-300 bg-indigo-50 text-indigo-600'
                                : 'border-[#E2E8F0] text-[#64748B] hover:bg-red-50 hover:text-red-500'
                            }`}
                          >
                            <ThumbsUp size={16} />
                          </button>
                          <button 
                            onClick={() => {
                              if (user) toggleBookmark(user.uid, note.id, { ...note });
                            }}
                            className="w-10 h-10 border border-[#E2E8F0] rounded-lg flex items-center justify-center text-[#64748B] hover:bg-indigo-50 hover:text-indigo-600 transition-all cursor-pointer"
                          >
                            <Bookmark size={16} />
                          </button>
                        </div>
                      </motion.div>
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
