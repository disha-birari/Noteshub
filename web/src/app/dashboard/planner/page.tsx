"use client";

import React, { useState, useEffect } from 'react';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase';
import { doc, getDoc, setDoc, doc as firestoreDoc, collection, onSnapshot, query } from 'firebase/firestore';
import { 
  CalendarRange, 
  Sparkles, 
  ChevronRight, 
  Check, 
  Clock, 
  TrendingUp, 
  Loader2, 
  Bookmark,
  Calendar,
  AlertCircle,
  Activity,
  FolderOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface PlanDay {
  day: number;
  title: string;
  tasks: string[];
}

export default function PlannerPage() {
  const { user, loading } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [userData, setUserData] = useState<any>(null);

  // Form inputs
  const [subject, setSubject] = useState('');
  const [examDate, setExamDate] = useState('');
  const [loadingUser, setLoadingUser] = useState(true);

  // Planner states
  const [generating, setGenerating] = useState(false);
  const [savedPlans, setSavedPlans] = useState<any[]>([]);
  const [activePlan, setActivePlan] = useState<any>(null);
  const [checkedTasks, setCheckedTasks] = useState<string[]>([]); // "day-idx" values

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch user data and saved plans
  useEffect(() => {
    if (!user || !mounted) return;

    const fetchUser = async () => {
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      if (userDoc.exists()) {
        setUserData(userDoc.data());
      }
      setLoadingUser(false);
    };
    fetchUser();

    // Listen to saved plans
    const q = query(collection(db, 'users', user.uid, 'studyPlans'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const plans = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setSavedPlans(plans);
      if (plans.length > 0 && !activePlan) {
        // Default to first saved plan
        setActivePlan(plans[0]);
        setCheckedTasks((plans[0] as any).progress || []);
      }
    }, (error) => {
      console.error("Error loading plans:", error);
    });

    return () => unsubscribe();
  }, [user, mounted]);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject || !examDate || !user || !userData) return;

    // Calculate days remaining
    const today = new Date();
    today.setHours(0,0,0,0);
    const target = new Date(examDate);
    target.setHours(0,0,0,0);
    const diffTime = target.getTime() - today.getTime();
    const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (daysRemaining <= 0) {
      alert("Exam date must be in the future!");
      return;
    }

    if (daysRemaining > 30) {
      alert("Please enter an exam date within the next 30 days to generate a targeted revision schedule.");
      return;
    }

    setGenerating(true);
    try {
      const response = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'planner',
          subject,
          daysRemaining,
          branch: userData.branch || 'cse',
          semester: userData.semester || '1'
        })
      });
      if (!response.ok) {
        throw new Error("Failed to generate study plan via secure API route");
      }
      const data = await response.json();
      const generatedPlan = data.result;

      if (Array.isArray(generatedPlan)) {
        const planDocRef = doc(db, 'users', user.uid, 'studyPlans', subject);
        const planPayload = {
          subject,
          examDate,
          daysRemaining,
          branch: userData.branch || 'cse',
          semester: userData.semester || '1',
          plan: generatedPlan,
          progress: [],
          updatedAt: new Date().toISOString()
        };

        await setDoc(planDocRef, planPayload);
        setActivePlan(planPayload);
        setCheckedTasks([]);
        setSubject('');
        setExamDate('');
      } else {
        throw new Error("Invalid plan array returned.");
      }
    } catch (err) {
      console.error("Error creating plan:", err);
      alert("Failed to generate plan. Please verify your exam date and try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleTask = async (dayKey: string) => {
    if (!user || !activePlan) return;

    let updatedTasks = [...checkedTasks];
    if (updatedTasks.includes(dayKey)) {
      updatedTasks = updatedTasks.filter(k => k !== dayKey);
    } else {
      updatedTasks.push(dayKey);
    }

    setCheckedTasks(updatedTasks);

    // Save to Firestore
    try {
      const planDocRef = doc(db, 'users', user.uid, 'studyPlans', activePlan.subject);
      await setDoc(planDocRef, {
        progress: updatedTasks
      }, { merge: true });
    } catch (err) {
      console.error("Error updating progress:", err);
    }
  };

  const selectPlan = (plan: any) => {
    setActivePlan(plan);
    setCheckedTasks(plan.progress || []);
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
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-6xl mx-auto flex flex-col gap-8">
        
        {/* Header */}
        <header className="flex justify-between items-start gap-4">
          <div>
            <h1 className="text-3xl font-black text-[#1E293B]">AI Study Planner</h1>
            <p className="text-[#64748B] font-medium mt-1">Syllabus-aligned revision roadmap for your exams</p>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          
          {/* Left panel: Plan Creator & Saved list */}
          <div className="lg:col-span-1 flex flex-col gap-6">
            
            {/* Create Plan Form */}
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col gap-5">
              <div>
                <h2 className="text-lg font-bold text-[#1E293B]">Create Roadmap</h2>
                <p className="text-xs text-slate-500 font-medium mt-1">AI generates a tailored study timeline</p>
              </div>

              <form onSubmit={handleCreatePlan} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Subject Name</label>
                  <input
                    required
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Database Management Systems"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 transition-all font-bold text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Exam Date</label>
                  <input
                    required
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 transition-all font-bold text-sm cursor-pointer"
                  />
                </div>

                <button
                  type="submit"
                  disabled={generating || !subject || !examDate}
                  className="w-full h-12 bg-[#1E293B] hover:bg-black text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {generating ? (
                    <>
                      <Loader2 className="animate-spin" size={16} />
                      Analyzing Syllabus...
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} />
                      Generate Roadmap
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Saved Roadmaps list */}
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col gap-4">
              <h2 className="text-sm font-black text-slate-400 uppercase tracking-widest">Your Study Plans</h2>
              
              {savedPlans.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                  {savedPlans.map(plan => (
                    <button
                      key={plan.id}
                      onClick={() => selectPlan(plan)}
                      className={`w-full p-4 rounded-2xl border text-left flex items-center justify-between cursor-pointer transition-all hover:shadow-sm ${
                        activePlan?.subject === plan.subject
                          ? 'border-indigo-300 bg-indigo-50/20 text-indigo-700 font-bold'
                          : 'border-slate-100 bg-white text-slate-600 hover:border-slate-200'
                      }`}
                    >
                      <div className="truncate pr-3">
                        <span className="text-xs font-bold block truncate">{plan.subject}</span>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase mt-0.5 tracking-wider block">
                          Exam in {plan.daysRemaining} days
                        </span>
                      </div>
                      <ChevronRight size={16} className="shrink-0" />
                    </button>
                  ))}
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
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">REVISION CHECKLIST</span>
                        <h2 className="text-2xl font-black text-slate-800 mt-1">{activePlan.subject}</h2>
                      </div>
                      <span className="px-3 py-1 bg-green-50 text-green-700 text-xs font-black rounded-full">
                        {completionPercentage}% Done
                      </span>
                    </div>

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

      </main>
    </div>
  );
}
