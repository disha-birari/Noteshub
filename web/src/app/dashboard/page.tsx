"use client";

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Plus, 
  Search, 
  FileText, 
  Folder, 
  Clock, 
  Settings, 
  LogOut,
  Bell,
  Sparkles,
  ArrowRight,
  ThumbsUp, 
  Eye, 
  Download, 
  Star,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Award,
  Flame,
  Check,
  Zap,
  BarChart2,
  BookOpen,
  HelpCircle,
  TrendingUp,
  Loader2
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import Sidebar from '@/components/Sidebar';
import UploadNoteModal from '@/components/UploadNoteModal';
import { auth, db } from '@/lib/firebase';
import { doc, getDoc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { incrementView, toggleLike, incrementDownload, toggleBookmark } from '@/lib/engagement';
import { formatDistanceToNow } from 'date-fns';
import { 
  getCurriculumProgress, 
  cacheUserProfile, 
  Subject, 
  resetCurriculumProgress 
} from '@/lib/curriculumData';

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  // Profile and default data states
  const [userData, setUserData] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [recommendedNotes, setRecommendedNotes] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [mounted, setMounted] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  // Tab View State: 'tracker' for curriculum, 'library' for original notes discovery
  const [activeView, setActiveView] = useState<'tracker' | 'library'>('tracker');

  // Syllabus tracker states
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);
  const [streak, setStreak] = useState<number>(1);

  // Set mounted state
  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchData = async () => {
    if (!user) return;
    try {
      setLoadingData(true);
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      
      if (userDoc.exists()) {
        const data = userDoc.data();
        setUserData(data);

        if (!data.onboardingCompleted) {
          router.push('/questionnaire');
          return;
        }

        // Cache user details locally for quick tool retrieval
        cacheUserProfile(user.uid, data.branch || 'cse', data.semester || '1');

        // Load curriculum progress
        const progress = getCurriculumProgress(user.uid, data.branch || 'cse', data.semester || '1');
        setSubjects(progress);

        // Load activity streak stats
        try {
          const statsStr = localStorage.getItem(`user_study_stats_${user.uid}`);
          if (statsStr) {
            const stats = JSON.parse(statsStr);
            setStreak(stats.streak || 1);
          }
        } catch (err) {
          console.error("Error reading activity stats:", err);
        }

        const notesRef = collection(db, 'notes');
        const branchLower = (data.branch || '').toLowerCase();
        
        // ML-Inspired Recommendation Query
        const q = query(
          notesRef, 
          where('branch', '==', branchLower)
        );

        const unsubscribe = onSnapshot(q, (snapshot) => {
          let allNotes = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
          
          // Scoring Algorithm
          const scoredNotes = allNotes.map(note => {
            let score = 0;
            
            // 1. Semester Match
            if (note.semester?.toString() === data.semester?.toString()) score += 100;
            
            // 2. Year Match
            if (note.year?.toString() === data.year?.toString()) score += 50;
            
            // 3. Engagement Score
            score += (note.likes || 0) * 5;
            score += (note.downloads || 0) * 10;
            score += (note.views || 0) * 1;
            
            // 4. Quality Multiplier
            score += (note.qualityScore || 5) * 2;

            return { ...note, recommendationScore: score };
          });

          scoredNotes.sort((a, b) => b.recommendationScore - a.recommendationScore);

          setRecommendedNotes(scoredNotes.slice(0, 4));
          setNotes(scoredNotes);
          setLoadingData(false);
        });

        return unsubscribe;
      } else {
        router.push('/questionnaire');
        setLoadingData(false);
      }
    } catch (error) {
      console.error("Error setting up data listener:", error);
      setError("Failed to load dashboard data.");
      setLoadingData(false);
    }
  };

  useEffect(() => {
    let unsubscribe: any;
    const setup = async () => {
      unsubscribe = await fetchData();
    };
    setup();
    return () => { if (unsubscribe) unsubscribe(); };
  }, [user, router]);

  // Handle unit note review trigger
  const handleReviewNotes = (subjectId: string, unitId: string, unitName: string) => {
    if (!user || !userData) return;
    // Mark notes as reviewed
    const updated = resetCurriculumProgress(user.uid, userData.branch, userData.semester); // placeholder or call direct progress update
    // Update local state
    const normBranch = (userData.branch || 'cse').toLowerCase();
    const normSem = userData.semester || '1';
    
    // Call progress update
    const nextSubjects = getCurriculumProgress(user.uid, normBranch, normSem);
    const updatedList = nextSubjects.map(sub => {
      if (sub.id === subjectId) {
        return {
          ...sub,
          units: sub.units.map(unit => {
            if (unit.id === unitId) {
              unit.notesReviewed = true;
              // Recalculate
              let notesScore = 20;
              let flashcardsScore = unit.flashcardsReviewed ? 20 : 0;
              let blueprintScore = unit.blueprintsGenerated > 0 ? 20 : 0;
              let quizScore = (unit.bestQuizScore / 5) * 40;
              unit.confidence = Math.min(100, Math.round(notesScore + flashcardsScore + blueprintScore + quizScore));
            }
            return unit;
          })
        };
      }
      return sub;
    });
    localStorage.setItem(`curriculum_progress_${user.uid}_${normBranch}_${normSem}`, JSON.stringify(updatedList));
    setSubjects(updatedList);

    // Redirect to libraries notes download
    router.push(`/dashboard/library`);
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

  const handleResetProgress = () => {
    if (window.confirm("Are you sure you want to reset your curriculum progress? This will clear all confidence meters.")) {
      const resetList = resetCurriculumProgress(user.uid, userData?.branch, userData?.semester);
      setSubjects(resetList);
    }
  };

  const filteredNotes = notes.filter(note => 
    note.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    note.subject?.toLowerCase().includes(searchQuery.toLowerCase())
  );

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
                placeholder="Search resources..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 pr-4 py-2 bg-white border border-[#E2E8F0] rounded-xl text-xs outline-none focus:border-[#1E293B] transition-all w-full md:w-56 font-semibold"
              />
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
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-650 flex items-center justify-center shrink-0">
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
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-650 flex items-center justify-center shrink-0">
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
            <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-650 flex items-center justify-center shrink-0">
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
            <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-655 flex items-center justify-center shrink-0">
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
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-55'
              }`}
            >
              <Zap size={14} /> Curriculum Progress Tracker
            </button>
            <button 
              onClick={() => setActiveView('library')}
              className={`flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeView === 'library' 
                  ? 'bg-slate-900 text-white shadow-md' 
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-55'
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
              {subjects.length > 0 ? (
                <div className="flex flex-col gap-4">
                  {subjects.map((subject) => {
                    const isExpanded = expandedSubject === subject.id;
                    
                    // Choose bar color based on progress
                    let barColor = "bg-rose-500";
                    let textColor = "text-rose-600";
                    let bgBadge = "bg-rose-50";
                    if (subject.progress >= 75) {
                      barColor = "bg-indigo-650";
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

                            <div className="w-8 h-8 rounded-lg bg-slate-55 flex items-center justify-center text-slate-400 hover:text-slate-700">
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
                                      unitBadgeColor = "bg-indigo-50 text-indigo-650 border border-indigo-100";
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
                                            onClick={() => handleReviewNotes(subject.id, unit.id, unit.name)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                                            title="View syllabus notes file"
                                          >
                                            <FileText size={12} /> Notes
                                          </button>
                                          
                                          <button
                                            onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=flashcards&subjectId=${subject.id}&unitId=${unit.id}&topic=${encodeURIComponent(unit.name)}`)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-violet-50 hover:text-violet-650 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                                          >
                                            <Star size={12} /> Flashcards
                                          </button>

                                          <button
                                            onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=quiz&subjectId=${subject.id}&unitId=${unit.id}&topic=${encodeURIComponent(unit.name)}`)}
                                            className="px-3 h-8.5 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-650 text-slate-700 font-bold rounded-lg text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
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
              {recommendedNotes.length > 0 && (
                <section>
                  <div className="flex items-center gap-2 mb-4">
                    <Sparkles size={16} className="text-amber-500" />
                    <h2 className="text-base font-bold text-[#1E293B]">Recommended Quality Notes</h2>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {recommendedNotes.map((note) => (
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
                            onClick={() => { incrementView(note.id); window.open(note.url, '_blank'); }}
                            className="flex-1 h-10 bg-[#1E293B] text-white rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-black transition-all cursor-pointer"
                          >
                            <Eye size={14} /> View Note
                          </button>
                          <button 
                            onClick={() => toggleLike(note.id)}
                            className="w-10 h-10 border border-[#E2E8F0] rounded-lg flex items-center justify-center text-[#64748B] hover:bg-red-50 hover:text-red-500 transition-all cursor-pointer"
                          >
                            <ThumbsUp size={16} />
                          </button>
                          <button 
                            onClick={() => {
                              if (user) toggleBookmark(user.uid, note.id, note);
                            }}
                            className="w-10 h-10 border border-[#E2E8F0] rounded-lg flex items-center justify-center text-[#64748B] hover:bg-indigo-50 hover:text-indigo-650 transition-all cursor-pointer"
                          >
                            <Bookmark size={16} />
                          </button>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </section>
              )}

              {/* All notes uploaded recently list */}
              <section>
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-base font-bold text-[#1E293B]">Recent from your specialization</h2>
                  <Button 
                    onClick={() => setIsUploadModalOpen(true)}
                    className="h-9 px-3.5 bg-slate-900 text-white hover:bg-black font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={14} /> Upload PDF
                  </Button>
                </div>
                <div className="space-y-3">
                  {filteredNotes.length > 0 ? (
                    filteredNotes.map((note) => (
                      <div 
                        key={note.id}
                        className="bg-white p-4 rounded-2xl border border-[#F1F5F9] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:border-blue-100 transition-all group text-left"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 bg-slate-50 text-slate-400 rounded-lg flex items-center justify-center group-hover:bg-blue-50 group-hover:text-blue-500 transition-colors shrink-0">
                            <FileText size={18} />
                          </div>
                          <div>
                            <h4 className="font-bold text-[#1E293B] text-xs leading-tight">{note.title}</h4>
                            <div className="flex items-center gap-2 mt-1.5 text-[9px] font-bold text-slate-450 uppercase">
                              <span>{note.subject}</span>
                              <span className="w-1 h-1 bg-[#CBD5E1] rounded-full" />
                              <span>{note.createdAt ? formatDistanceToNow(new Date(note.createdAt.seconds * 1000)) + ' ago' : 'Just now'}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-6 justify-between sm:justify-end w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-50">
                          <div className="flex items-center gap-3 text-[#94A3B8]">
                            <div className="flex items-center gap-1 text-[10px] font-bold"><Eye size={12} /> {note.views || 0}</div>
                            <div className="flex items-center gap-1 text-[10px] font-bold"><ThumbsUp size={12} /> {note.likes || 0}</div>
                          </div>
                          <button 
                            onClick={() => { incrementDownload(note.id); incrementView(note.id); window.open(note.url, '_blank'); }}
                            className="h-9 px-3 border border-[#E2E8F0] rounded-lg text-xs font-bold text-[#1E293B] hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
                          >
                            <Download size={14} /> Get PDF
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-10 bg-slate-50/50 border-2 border-dashed border-slate-200 rounded-2xl">
                      <FileText className="mx-auto text-slate-300 mb-2" size={28} />
                      <p className="text-xs font-bold text-slate-450 uppercase">No notes found for this query.</p>
                    </div>
                  )}
                </div>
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
        onUploadSuccess={() => fetchData()}
      />
    </div>
  );
}
