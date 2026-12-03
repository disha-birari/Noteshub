"use client";

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { db } from '@/lib/firebase';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import Sidebar from '@/components/Sidebar';
import PDFStudyStudio from '@/components/PDFStudyStudio';
import UploadNoteModal from '@/components/UploadNoteModal';
import { 
  Brain, 
  Sparkles, 
  FileText, 
  ChevronRight, 
  FileEdit, 
  HelpCircle, 
  Grid,
  TrendingUp,
  Loader2,
  FolderOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMounted } from '@/hooks/useMounted';

interface NoteItem {
  id: string;
  title?: string;
  subject?: string;
  branch?: string;
  semester?: string;
  description?: string;
}

export default function AIToolsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [userData, setUserData] = useState<{ branch?: string; semester?: string } | null>(null);
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [customTopic, setCustomTopic] = useState('');
  const [useCustomText, setUseCustomText] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const mounted = useMounted();

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setUserData(snap.data() as { branch?: string; semester?: string });
        }
      },
      (err) => {
        console.error('Error listening to user profile:', err);
      }
    );

    // Fetch published notes so admin semester notes are available in AI Study Center
    const q = query(collection(db, 'notes'), where('status', '==', 'published'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const allNotes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<NoteItem, 'id'>) }));
      setNotes(allNotes);
      if (allNotes.length > 0) {
        setSelectedNoteId(prev => prev || allNotes[0].id);
      }
      setLoadingNotes(false);
    }, (error) => {
      console.error("Error loading notes:", error);
      setLoadingNotes(false);
    });

    return () => {
      unsubUser();
      unsubscribe();
    };
  }, [user, mounted]);

  const handleLaunchTool = (toolPath: string) => {
    // If it's the blueprint, route directly to its page
    if (toolPath === 'blueprint') {
      if (useCustomText) {
        if (!customTopic.trim()) {
          alert("Please enter a custom study topic or concept first.");
          return;
        }
        router.push(`/dashboard/ai-tools/blueprint?topic=${encodeURIComponent(customTopic.trim())}`);
      } else {
        if (!selectedNoteId) {
          alert("Please select a study note or switch to entering a custom topic.");
          return;
        }
        router.push(`/dashboard/ai-tools/blueprint?noteId=${selectedNoteId}`);
      }
      return;
    }

    // Direct Unified Workspace launch
    if (toolPath === 'workspace') {
      if (useCustomText) {
        if (!customTopic.trim()) {
          alert("Please enter a custom study topic or concept first.");
          return;
        }
        router.push(`/dashboard/ai-tools/workspace?topic=${encodeURIComponent(customTopic.trim())}`);
      } else {
        if (!selectedNoteId) {
          alert("Please select a study note or switch to entering a custom topic.");
          return;
        }
        router.push(`/dashboard/ai-tools/workspace?noteId=${selectedNoteId}`);
      }
      return;
    }

    // Map summarizer, flashcards, quiz toolpaths to their respective workspace tabs
    let tabParam = 'summary';
    if (toolPath === 'flashcards') tabParam = 'flashcards';
    if (toolPath === 'quiz') tabParam = 'quiz';

    if (useCustomText) {
      if (!customTopic.trim()) {
        alert("Please enter a custom study topic or concept first.");
        return;
      }
      router.push(`/dashboard/ai-tools/workspace?tab=${tabParam}&topic=${encodeURIComponent(customTopic.trim())}`);
    } else {
      if (!selectedNoteId) {
        alert("Please select a study note or switch to entering a custom topic.");
        return;
      }
      router.push(`/dashboard/ai-tools/workspace?tab=${tabParam}&noteId=${selectedNoteId}`);
    }
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const selectedNote = notes.find(n => n.id === selectedNoteId);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-6xl mx-auto">
        {/* Header banner */}
        <header className="mb-10 relative overflow-hidden bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-8 md:p-10 rounded-3xl text-white shadow-xl">
          <div className="absolute top-[-200px] right-[-200px] w-96 h-96 bg-indigo-500/10 blur-[100px] rounded-full" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3">
              <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 text-xs font-black uppercase rounded-full tracking-widest flex items-center gap-1.5 w-fit">
                <Sparkles size={12} className="animate-pulse" />
                Next-Gen AI Tutor
              </span>
              <h1 className="text-3xl md:text-4xl lg:text-5xl font-black leading-tight tracking-tight">
                AI Study Center
              </h1>
              <p className="text-slate-300 font-medium max-w-xl text-sm md:text-base leading-relaxed">
                Transform standard files into custom revision materials. Generate instant bulleted summaries, interactive 3D flashcards, or mock exams based on your syllabus.
              </p>
            </div>
            <div className="hidden lg:flex items-center justify-center w-24 h-24 bg-white/5 border border-white/10 rounded-2xl backdrop-blur-md">
              <Brain size={48} className="text-indigo-400 animate-pulse" />
            </div>
          </div>
        </header>

        {/* Direct 3-Option PDF & Notes Study Studio (Quiz, Summarize, Mock Exam) */}
        <div className="mb-10">
          <PDFStudyStudio
            notes={notes}
            onOpenUploadWizard={() => setIsUploadModalOpen(true)}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* Left panel: Source Selection */}
          <div className="lg:col-span-1 flex flex-col gap-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col gap-6">
              <div>
                <h2 className="text-xl font-bold text-[#1E293B]">1. Select Source</h2>
                <p className="text-xs text-[#64748B] font-medium mt-1">Choose an uploaded note or type a study topic</p>
              </div>

              {/* Mode toggles */}
              <div className="flex gap-2 p-1.5 bg-slate-50 rounded-2xl border border-slate-100">
                <button
                  onClick={() => setUseCustomText(false)}
                  className={`flex-1 py-3 text-xs font-bold rounded-xl transition-all cursor-pointer ${!useCustomText ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  My Notes
                </button>
                <button
                  onClick={() => setUseCustomText(true)}
                  className={`flex-1 py-3 text-xs font-bold rounded-xl transition-all cursor-pointer ${useCustomText ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                >
                  Custom Topic
                </button>
              </div>

              {/* Switchable Inputs */}
              <AnimatePresence mode="wait">
                {!useCustomText ? (
                  <motion.div
                    key="notes-selector"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="space-y-4"
                  >
                    <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Your Note files</label>
                    {loadingNotes ? (
                      <div className="flex justify-center py-6">
                        <Loader2 className="animate-spin text-slate-300" size={24} />
                      </div>
                    ) : notes.length > 0 ? (
                      <div className="relative">
                        <select
                          value={selectedNoteId}
                          onChange={(e) => setSelectedNoteId(e.target.value)}
                          className="w-full pl-10 pr-4 py-4.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-semibold text-sm appearance-none cursor-pointer"
                        >
                          {notes.map(note => (
                            <option key={note.id} value={note.id}>
                              {note.title}
                            </option>
                          ))}
                        </select>
                        <FileText className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                      </div>
                    ) : (
                      <div className="p-6 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                        <FolderOpen className="mx-auto text-slate-300 mb-2" size={28} />
                        <p className="text-xs font-bold text-slate-400">No notes uploaded yet.</p>
                        <button
                          onClick={() => router.push('/dashboard/library')}
                          className="mt-3 text-xs font-black text-indigo-600 hover:underline cursor-pointer"
                        >
                          Go to Library to upload
                        </button>
                      </div>
                    )}

                    {selectedNote && (
                      <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex flex-col gap-2">
                        <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Selected Details</span>
                        <div className="text-xs font-bold text-slate-700">Subject: <span className="font-semibold text-slate-500">{selectedNote.subject}</span></div>
                        <div className="text-xs font-bold text-slate-700">Curriculum: <span className="font-semibold text-slate-500">{selectedNote.branch?.toUpperCase()} • Sem {selectedNote.semester}</span></div>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="custom-topic"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="space-y-4"
                  >
                    <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Study Concept / Exam Topic</label>
                    <input
                      type="text"
                      value={customTopic}
                      onChange={(e) => setCustomTopic(e.target.value)}
                      placeholder="e.g. Dijkstra's Algorithm, Photosynthesis, RDBMS"
                      className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-semibold text-sm"
                    />
                    <p className="text-[10px] text-slate-400 font-semibold leading-relaxed">
                      AI will research and generate materials for this topic dynamically based on standard university syllabi.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right panel: Tool Options */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            <div className="bg-white p-6 lg:p-8 rounded-3xl border border-slate-100 shadow-sm flex flex-col gap-6">
              <div>
                <h2 className="text-xl font-bold text-[#1E293B]">2. Choose AI Engine</h2>
                <p className="text-xs text-[#64748B] font-medium mt-1">Select the tool you want to generate with AI</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 lg:gap-6">
                
                {/* Featured AI Study Workspace Card */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.01 }}
                  onClick={() => handleLaunchTool('workspace')}
                  className="p-6 bg-gradient-to-br from-indigo-50/50 to-violet-50/50 border border-indigo-100 hover:border-indigo-400 rounded-3xl cursor-pointer transition-all flex flex-col gap-4 text-left group hover:shadow-xl shadow-slate-100 sm:col-span-2"
                >
                  <div className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center shadow-md">
                    <Sparkles size={22} className="animate-pulse" />
                  </div>
                  <div>
                    <span className="text-[9px] font-black text-indigo-600 bg-white border border-indigo-100 rounded-full px-2.5 py-1 uppercase tracking-widest block w-fit">
                      ⭐️ Recommended Unified Experience
                    </span>
                    <h3 className="font-bold text-[#1E293B] text-base group-hover:text-indigo-600 transition-colors mt-3">AI Study Workspace</h3>
                    <p className="text-xs text-slate-500 font-semibold leading-relaxed mt-2">
                      Access all interactive modules in one unified hub! Generate concise Summaries, study 3D Flashcards, practice with MCQs, and chat directly with your Grounded AI Tutor.
                    </p>
                  </div>
                  <div className="mt-auto pt-4 text-xs font-black text-indigo-600 flex items-center gap-1">
                    Open Unified Workspace <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>

                {/* Summarizer Card */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.01 }}
                  onClick={() => handleLaunchTool('summarizer')}
                  className="p-6 bg-[#F8FAFC] border border-slate-100 hover:border-indigo-300 rounded-3xl cursor-pointer transition-all flex flex-col gap-4 text-left group hover:shadow-xl shadow-slate-100"
                >
                  <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white transition-all shadow-sm">
                    <FileEdit size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1E293B] text-base group-hover:text-indigo-600 transition-colors">AI Summarizer</h3>
                    <p className="text-xs text-slate-500 font-medium leading-relaxed mt-2">
                      Get key ideas, formulas, and cheatsheets packed into bullet points.
                    </p>
                  </div>
                  <div className="mt-auto pt-4 text-xs font-black text-indigo-600 flex items-center gap-1">
                    Summarize <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>

                {/* Flashcard Card */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.01 }}
                  onClick={() => handleLaunchTool('flashcards')}
                  className="p-6 bg-[#F8FAFC] border border-slate-100 hover:border-violet-300 rounded-3xl cursor-pointer transition-all flex flex-col gap-4 text-left group hover:shadow-xl shadow-slate-100"
                >
                  <div className="w-12 h-12 bg-violet-50 text-violet-600 rounded-2xl flex items-center justify-center group-hover:bg-violet-600 group-hover:text-white transition-all shadow-sm">
                    <Grid size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1E293B] text-base group-hover:text-violet-600 transition-colors">3D Flashcards</h3>
                    <p className="text-xs text-slate-500 font-medium leading-relaxed mt-2">
                      Test memory retention with dynamic double-sided interactive cards.
                    </p>
                  </div>
                  <div className="mt-auto pt-4 text-xs font-black text-violet-600 flex items-center gap-1">
                    Generate Deck <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>

                {/* Quiz Card */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.01 }}
                  onClick={() => handleLaunchTool('quiz')}
                  className="p-6 bg-[#F8FAFC] border border-slate-100 hover:border-emerald-300 rounded-3xl cursor-pointer transition-all flex flex-col gap-4 text-left group hover:shadow-xl shadow-slate-100"
                >
                  <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition-all shadow-sm">
                    <HelpCircle size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1E293B] text-base group-hover:text-emerald-600 transition-colors">Exam Practice Quiz</h3>
                    <p className="text-xs text-slate-500 font-medium leading-relaxed mt-2">
                      Generate multiple choice tests with grading, score cards, and rationales.
                    </p>
                  </div>
                  <div className="mt-auto pt-4 text-xs font-black text-emerald-600 flex items-center gap-1">
                    Practice Quiz <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>

                {/* Exam Blueprint & Grounded RAG Card */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.01 }}
                  onClick={() => handleLaunchTool('blueprint')}
                  className="p-6 bg-[#F8FAFC] border border-slate-100 hover:border-indigo-300 rounded-3xl cursor-pointer transition-all flex flex-col gap-4 text-left group hover:shadow-xl shadow-slate-100"
                >
                  <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white transition-all shadow-sm">
                    <TrendingUp size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1E293B] text-base group-hover:text-indigo-600 transition-colors">Exam Blueprint & RAG</h3>
                    <p className="text-xs text-slate-500 font-medium leading-relaxed mt-2">
                      Upload syllabus + PYQs to analyze weightage, priorities, and chat in grounded RAG.
                    </p>
                  </div>
                  <div className="mt-auto pt-4 text-xs font-black text-indigo-600 flex items-center gap-1">
                    Analyze & Ground <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>

              </div>
            </div>
          </div>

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
