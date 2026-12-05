"use client";

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { db } from '@/lib/firebase';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { toast } from 'sonner';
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
          toast.warning('Please enter a custom study topic or concept first.');
          return;
        }
        router.push(`/dashboard/ai-tools/blueprint?topic=${encodeURIComponent(customTopic.trim())}`);
      } else {
        if (!selectedNoteId) {
          toast.warning('Please select a study note or switch to entering a custom topic.');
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
          toast.warning('Please enter a custom study topic or concept first.');
          return;
        }
        router.push(`/dashboard/ai-tools/workspace?topic=${encodeURIComponent(customTopic.trim())}`);
      } else {
        if (!selectedNoteId) {
          toast.warning('Please select a study note or switch to entering a custom topic.');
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
        toast.warning('Please enter a custom study topic or concept first.');
        return;
      }
      router.push(`/dashboard/ai-tools/workspace?tab=${tabParam}&topic=${encodeURIComponent(customTopic.trim())}`);
    } else {
      if (!selectedNoteId) {
        toast.warning('Please select a study note or switch to entering a custom topic.');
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
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full">
        {/* Architectural Header */}
        <header className="mb-8 pb-5 border-b border-[#E5E5DF] flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Study Intelligence Suite
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              AI Study Center
            </h1>
            <p className="text-sm text-[#575752] max-w-2xl">
              Generate structured summaries, interactive 3D flashcards, mock exams, and syllabus PYQ blueprints from your notes.
            </p>
          </div>
          <div className="px-3 py-1.5 bg-white border border-[#E5E5DF] rounded-lg text-xs font-mono text-[#575752] inline-flex items-center gap-2 shrink-0">
            <Brain size={14} className="text-[#1D4ED8]" />
            {notes.length} Published Notes Linked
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
          <div className="lg:col-span-1 flex flex-col gap-5">
            <div className="bg-white p-6 rounded-xl border border-[#E5E5DF] flex flex-col gap-5">
              <div>
                <h2 className="text-base font-bold text-[#141413]">1. Select Source</h2>
                <p className="text-xs text-[#575752] mt-0.5">Choose an uploaded note or enter a topic</p>
              </div>

              {/* Mode toggles */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F1EC] rounded-lg border border-[#E5E5DF]">
                <button
                  onClick={() => setUseCustomText(false)}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${!useCustomText ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'}`}
                >
                  My Notes
                </button>
                <button
                  onClick={() => setUseCustomText(true)}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${useCustomText ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'}`}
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
          <div className="lg:col-span-2 flex flex-col gap-5">
            <div className="bg-white p-6 rounded-xl border border-[#E5E5DF] flex flex-col gap-5">
              <div>
                <h2 className="text-base font-bold text-[#141413]">2. Launch AI Workspace</h2>
                <p className="text-xs text-[#575752] mt-0.5">Select a study mode to launch with your chosen material</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Featured AI Study Workspace Card */}
                <button
                  type="button"
                  onClick={() => handleLaunchTool('workspace')}
                  className="p-5 bg-[#FBFBF9] border border-[#C7D2FE] hover:border-[#1D4ED8] rounded-xl cursor-pointer transition-colors flex flex-col gap-3 text-left group sm:col-span-2"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="w-9 h-9 bg-[#1D4ED8] text-white rounded-lg flex items-center justify-center">
                      <Sparkles size={17} />
                    </div>
                    <span className="text-[11px] font-mono text-[#1D4ED8] bg-[#EEF2FF] border border-[#C7D2FE] rounded px-2 py-0.5">
                      RECOMMENDED
                    </span>
                  </div>
                  <div>
                    <h3 className="font-bold text-[#141413] text-base group-hover:text-[#1D4ED8] transition-colors">
                      Unified AI Study Workspace
                    </h3>
                    <p className="text-xs text-[#575752] leading-relaxed mt-1">
                      Generate summaries and cheatsheets, flip 3D flashcards, take practice quizzes, and chat with a grounded AI tutor in one split-screen studio.
                    </p>
                  </div>
                  <div className="pt-1 text-xs font-semibold text-[#1D4ED8] inline-flex items-center gap-1">
                    Open Workspace <ChevronRight size={14} />
                  </div>
                </button>

                {/* Summarizer Card */}
                <button
                  type="button"
                  onClick={() => handleLaunchTool('summarizer')}
                  className="p-5 bg-white border border-[#E5E5DF] hover:border-[#1D4ED8] rounded-xl cursor-pointer transition-colors flex flex-col gap-3 text-left group"
                >
                  <div className="w-9 h-9 bg-[#F1F1EC] text-[#141413] rounded-lg flex items-center justify-center group-hover:bg-[#EEF2FF] group-hover:text-[#1D4ED8] transition-colors">
                    <FileEdit size={17} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#141413] text-sm">AI Summarizer</h3>
                    <p className="text-xs text-[#575752] leading-relaxed mt-1">
                      Structured key definitions, comparison tables, formulas, and revision takeaways.
                    </p>
                  </div>
                  <div className="mt-auto pt-1 text-xs font-semibold text-[#1D4ED8] inline-flex items-center gap-1">
                    Summarize <ChevronRight size={13} />
                  </div>
                </button>

                {/* Flashcard Card */}
                <button
                  type="button"
                  onClick={() => handleLaunchTool('flashcards')}
                  className="p-5 bg-white border border-[#E5E5DF] hover:border-[#1D4ED8] rounded-xl cursor-pointer transition-colors flex flex-col gap-3 text-left group"
                >
                  <div className="w-9 h-9 bg-[#F1F1EC] text-[#141413] rounded-lg flex items-center justify-center group-hover:bg-[#EEF2FF] group-hover:text-[#1D4ED8] transition-colors">
                    <Grid size={17} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#141413] text-sm">3D Flashcard Deck</h3>
                    <p className="text-xs text-[#575752] leading-relaxed mt-1">
                      Interactive active-recall cards with mastery progress tracking.
                    </p>
                  </div>
                  <div className="mt-auto pt-1 text-xs font-semibold text-[#1D4ED8] inline-flex items-center gap-1">
                    Generate Deck <ChevronRight size={13} />
                  </div>
                </button>

                {/* Quiz Card */}
                <button
                  type="button"
                  onClick={() => handleLaunchTool('quiz')}
                  className="p-5 bg-white border border-[#E5E5DF] hover:border-[#15803D] rounded-xl cursor-pointer transition-colors flex flex-col gap-3 text-left group"
                >
                  <div className="w-9 h-9 bg-[#F1F1EC] text-[#141413] rounded-lg flex items-center justify-center group-hover:bg-[#ECFDF5] group-hover:text-[#15803D] transition-colors">
                    <HelpCircle size={17} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#141413] text-sm">Exam Practice Quiz</h3>
                    <p className="text-xs text-[#575752] leading-relaxed mt-1">
                      Multiple-choice tests with instant scoring and answer rationales.
                    </p>
                  </div>
                  <div className="mt-auto pt-1 text-xs font-semibold text-[#15803D] inline-flex items-center gap-1">
                    Practice Quiz <ChevronRight size={13} />
                  </div>
                </button>

                {/* Exam Blueprint & Grounded RAG Card */}
                <button
                  type="button"
                  onClick={() => handleLaunchTool('blueprint')}
                  className="p-5 bg-white border border-[#E5E5DF] hover:border-[#1D4ED8] rounded-xl cursor-pointer transition-colors flex flex-col gap-3 text-left group"
                >
                  <div className="w-9 h-9 bg-[#F1F1EC] text-[#141413] rounded-lg flex items-center justify-center group-hover:bg-[#EEF2FF] group-hover:text-[#1D4ED8] transition-colors">
                    <TrendingUp size={17} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[#141413] text-sm">Exam Blueprint &amp; PYQs</h3>
                    <p className="text-xs text-[#575752] leading-relaxed mt-1">
                      Map syllabus modules against past papers to estimate marks weightage.
                    </p>
                  </div>
                  <div className="mt-auto pt-1 text-xs font-semibold text-[#1D4ED8] inline-flex items-center gap-1">
                    Analyze &amp; Ground <ChevronRight size={13} />
                  </div>
                </button>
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
