"use client";

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { db } from '@/lib/firebase';
import { 
  collection, 
  addDoc, 
  onSnapshot, 
  query, 
  where,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { updateUnitProgress, resolveUserProfile } from '@/lib/curriculumData';
import { generateAI } from '@/lib/aiClient';
import { toast } from 'sonner';
import { getNoteExtractedText } from '@/lib/noteUtils';
import { useMounted } from '@/hooks/useMounted';
import { 
  TrendingUp, 
  Sparkles, 
  ArrowLeft, 
  FileText, 
  ChevronRight, 
  Loader2, 
  Award, 
  Plus, 
  X, 
  Brain, 
  Check,
  ListTodo,
  Send,
  Calendar,
  AlertTriangle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface BlueprintNote {
  id: string;
  title: string;
  subject?: string;
  description?: string;
}

interface BlueprintUnit {
  unitNumber?: number;
  title: string;
  priority: string;
  frequencyCount?: number;
  estimatedWeightage?: number;
  keyFocusConcepts?: string[];
}

interface BlueprintPrediction {
  id: string;
  question: string;
  estimatedMarks?: number;
  unit: string;
  modelAnswer: string;
}

interface BlueprintData {
  id?: string;
  subject: string;
  syllabusText?: string;
  pyqText?: string;
  units?: BlueprintUnit[];
  predictions?: BlueprintPrediction[];
  markingSchemeInsights?: string[];
  createdAt?: unknown;
}

interface BlueprintChatMsg {
  id: string;
  role: string;
  text: string;
}

function BlueprintContent() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId');
  const queryTopic = searchParams.get('topic');
  const subjectId = searchParams.get('subjectId');
  const unitId = searchParams.get('unitId');

  // Core States
  const mounted = useMounted();
  const [activeTab, setActiveTab] = useState<'analysis' | 'chat'>('analysis');
  const [notes, setNotes] = useState<BlueprintNote[]>([]);
  
  // Ingestion States (pre-populate immediately when launched with ?topic=...)
  const [subjectName, setSubjectName] = useState(queryTopic || '');
  const [syllabusText, setSyllabusText] = useState(
    queryTopic ? `Syllabus and key learning outcomes regarding: ${queryTopic}` : ''
  );
  const [pyqText, setPyqText] = useState('');
  
  // Selected notes references
  const [selectedSyllabusNoteId, setSelectedSyllabusNoteId] = useState(noteId || '');
  const [selectedPyqNoteId, setSelectedPyqNoteId] = useState('');

  // Blueprint Analysis States
  const [analyzing, setAnalyzing] = useState(false);
  const [blueprint, setBlueprint] = useState<BlueprintData | null>(null);
  
  // Past Blueprints States
  const [pastBlueprints, setPastBlueprints] = useState<BlueprintData[]>([]);
  const [showPastList, setShowPastList] = useState(false);
  const [loadingPast, setLoadingPast] = useState(false);

  // RAG Grounded Chat States
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<BlueprintChatMsg[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Predicted Questions Expanded States
  const [expandedPredictionId, setExpandedPredictionId] = useState<string | null>(null);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  // Fetch Library & Shared Semester Notes for Selection
  useEffect(() => {
    if (!user || !mounted) return;

    const q = query(collection(db, 'notes'), where('status', '==', 'published'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const allNotes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<BlueprintNote, 'id'>) }));
      setNotes(allNotes);
      if (noteId) {
        const matchingNote = allNotes.find(n => n.id === noteId);
        if (matchingNote) {
          setSubjectName(prev => prev || matchingNote.subject || matchingNote.title);
          setSelectedSyllabusNoteId(noteId);
          void getNoteExtractedText(matchingNote.id, matchingNote.description).then((content) => {
            setSyllabusText(prev => prev || `Course Notes/Syllabus for ${matchingNote.title}:\n${content}`);
          });
        }
      }
    }, (error) => {
      console.error("Error loading notes:", error);
    });

    return () => unsubscribe();
  }, [user, mounted, noteId]);

  // Load Past Blueprints from Firestore
  useEffect(() => {
    if (!user || !mounted) return;

    const blueprintQuery = query(
      collection(db, 'users', user.uid, 'blueprints'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(blueprintQuery, (snapshot) => {
      const plans = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<BlueprintData, 'id'>) }));
      setPastBlueprints(plans);
      setLoadingPast(false);
    }, (err) => {
      console.error("Error fetching past blueprints:", err);
      setLoadingPast(false);
    });

    return () => unsubscribe();
  }, [user, mounted]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

  // Handle syllabus note selection change
  const handleSyllabusNoteChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedSyllabusNoteId(val);
    if (!val) {
      setSyllabusText('');
      return;
    }
    const selected = notes.find(n => n.id === val);
    if (selected) {
      if (!subjectName) setSubjectName(selected.subject || selected.title);
      void getNoteExtractedText(selected.id, selected.description).then((content) => {
        setSyllabusText(`Syllabus/Content of ${selected.title}:\n${content}`);
      });
    }
  };

  // Handle PYQ note selection change
  const handlePyqNoteChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedPyqNoteId(val);
    if (!val) {
      setPyqText('');
      return;
    }
    const selected = notes.find(n => n.id === val);
    if (selected) {
      void getNoteExtractedText(selected.id, selected.description).then((content) => {
        setPyqText(`Previous Year Questions of ${selected.title}:\n${content}`);
      });
    }
  };

  // Trigger Gemini Analysis & Ingestion
  const handleGenerateBlueprint = async () => {
    if (!subjectName.trim()) {
      toast.warning('Please provide a subject name.');
      return;
    }
    if (!syllabusText.trim()) {
      toast.warning('Please provide the Course Syllabus text or select an uploaded syllabus note.');
      return;
    }
    if (!pyqText.trim()) {
      toast.warning('Please provide Previous Year Questions (PYQs) text or select an uploaded PYQ note.');
      return;
    }

    setAnalyzing(true);
    try {
      // 1. Generate comparative blueprint via AI
      const result = (await generateAI({
        type: 'blueprint',
        syllabusText,
        pyqText
      })) as BlueprintData;
      const data = result;
      
      const fullBlueprint: BlueprintData = {
        ...data,
        subject: subjectName.trim(),
        syllabusText,
        pyqText,
        createdAt: new Date().toISOString()
      };

      setBlueprint(fullBlueprint);

      // 2. Persist to Firestore under /users/{userId}/blueprints
      if (user) {
        await addDoc(collection(db, 'users', user.uid, 'blueprints'), {
          ...fullBlueprint,
          createdAt: serverTimestamp()
        });
        if (subjectId && unitId) {
          const { branch, semester } = await resolveUserProfile(user.uid);
          await updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'blueprint');
        }
      }

      // 3. Reset RAG Chat
      setChatMessages([
        {
          id: 'initial',
          role: 'model',
          text: `Welcome to the Grounded RAG Study Chat for **${subjectName}**! 🎓
          
I have fully indexed your course syllabus and previous year questions. I will answer any study questions, formulate practice mock questions, or explain concepts strictly grounded in your materials. 

**Quick Grounded Prompts:**
* "Give me a mock exam question on the most critical unit"
* "What is the expected marks weightage of this syllabus?"
* "Outline a 3-day revision strategy based on the high yield units"`
        }
      ]);
      setActiveTab('analysis');

    } catch (err: unknown) {
      console.error("Blueprint generation failed:", err);
      const message = err instanceof Error ? err.message : String(err);
      toast.error(`Exam Blueprint analysis failed: ${message}`);
    } finally {
      setAnalyzing(false);
    }
  };

  // Load a pre-existing blueprint
  const handleSelectPastBlueprint = (plan: BlueprintData) => {
    setBlueprint(plan);
    setSubjectName(plan.subject);
    setSyllabusText(plan.syllabusText || '');
    setPyqText(plan.pyqText || '');
    setShowPastList(false);
    
    // Ingest the selected blueprint context into the chat
    setChatMessages([
      {
        id: 'initial',
        role: 'model',
        text: `Loaded study blueprint for **${plan.subject}**. I am ready to help you revise based strictly on this blueprint!`
      }
    ]);
  };

  // Grounded RAG Chat Process
  const sendBlueprintChat = async (userMessage: string) => {
    if (!userMessage.trim() || !blueprint || chatLoading) return;

    setChatInput('');
    setChatMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', text: userMessage }]);
    setChatLoading(true);

    try {
      const systemInstruction = `You are an expert exam coach and academic mentor. You are helping a student prepare for their exam on ${blueprint.subject}.
      Ground all your answers strictly in the provided Course Syllabus and Previous Year Question Papers (PYQs). 
      Format your explanations cleanly using markdown, bold headers, and key callouts.
      If the student asks about a concept not covered in the syllabus or PYQs, politely guide them back, explaining that your grounding context is locked to their exam specifications.
      
      Course Syllabus:
      ${blueprint.syllabusText}
      
      Previous Year Questions (PYQs):
      ${blueprint.pyqText}`;

      const result = await generateAI({
        type: 'chat',
        systemInstruction,
        history: chatMessages.slice(1),
        message: userMessage
      });

      setChatMessages(prev => [...prev, { id: Date.now().toString(), role: 'model', text: String(result) }]);
    } catch (err: unknown) {
      console.error("Grounded chat query failed:", err);
      const message = err instanceof Error ? err.message : "Sorry, I had trouble contacting my cognitive server. Please try again.";
      setChatMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'model', 
        text: message
      }]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendChatMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await sendBlueprintChat(chatInput.trim());
  };

  const triggerQuickPrompt = (text: string) => {
    void sendBlueprintChat(text);
  };

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 flex flex-col h-screen pt-14 lg:pt-0 overflow-hidden">
        
        {/* Page Top Header */}
        <header className="px-6 py-4 bg-[#FBFBF9] border-b border-[#E5E5DF] flex justify-between items-center shrink-0 z-10">
          <div className="flex items-center gap-3.5">
            <button 
              onClick={() => {
                if (blueprint) {
                  setBlueprint(null);
                } else {
                  router.push('/dashboard/ai-tools');
                }
              }}
              className="p-2 hover:bg-[#F1F1EC] rounded-lg transition-colors text-[#575752] hover:text-[#141413] cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-9 h-9 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center">
              <TrendingUp size={17} />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#141413]">
                {blueprint ? `${blueprint.subject} Exam Blueprint` : 'Exam Blueprint & PYQ Analyzer'}
              </h1>
              <p className="text-xs text-[#575752]">
                {blueprint ? 'Comparative syllabus & past paper weightage metrics' : 'Compare syllabus units with previous year papers'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!blueprint && pastBlueprints.length > 0 && (
              <button
                onClick={() => setShowPastList(!showPastList)}
                className="h-10 px-4 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
              >
                <Calendar size={14} />
                {showPastList ? 'Ingest New' : 'Saved Blueprints'}
                <span className="w-4 h-4 bg-indigo-50 text-indigo-600 rounded-full text-[9px] font-black flex items-center justify-center">
                  {pastBlueprints.length}
                </span>
              </button>
            )}
            {blueprint && (
              <button
                onClick={() => setBlueprint(null)}
                className="h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
              >
                <Plus size={14} />
                New Ingestion
              </button>
            )}
          </div>
        </header>

        {/* Content Area */}
        <div className="flex-1 overflow-hidden relative">
          <AnimatePresence mode="wait">
            
            {/* SAVED BLUEPRINTS DRAWER / LIST */}
            {showPastList && !blueprint && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 15 }}
                className="absolute inset-0 bg-slate-50/95 z-40 p-6 overflow-y-auto"
              >
                <div className="max-w-3xl mx-auto space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h2 className="text-xl font-bold text-[#1E293B]">Your Saved Blueprints</h2>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">Select a previously compiled comparative blueprint</p>
                    </div>
                    <button 
                      onClick={() => setShowPastList(false)}
                      className="p-2 hover:bg-white rounded-xl text-slate-400 hover:text-slate-900 border border-transparent hover:border-slate-100 transition-all cursor-pointer"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {loadingPast ? (
                    <div className="flex justify-center py-20">
                      <Loader2 className="animate-spin text-indigo-600" size={36} />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {pastBlueprints.map(plan => (
                        <div
                          key={plan.id}
                          onClick={() => handleSelectPastBlueprint(plan)}
                          className="p-6 bg-white border border-slate-100 hover:border-indigo-300 rounded-3xl cursor-pointer transition-all shadow-sm hover:shadow-md flex flex-col gap-4 text-left group"
                        >
                          <div className="flex justify-between items-start">
                            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center font-bold">
                              {plan.subject.charAt(0)}
                            </div>
                            <span className="text-[9px] font-black text-slate-400 uppercase bg-slate-50 px-2 py-1 rounded-md">
                              {plan.units?.length || 0} Units Indexed
                            </span>
                          </div>
                          <div>
                            <h3 className="font-bold text-slate-800 text-sm group-hover:text-indigo-600 transition-colors">{plan.subject}</h3>
                            <p className="text-[10px] text-slate-400 font-bold mt-1 uppercase">
                              Key Target: {plan.units?.find((u) => u.priority === 'MUST STUDY')?.title || 'High-yielding chapters'}
                            </p>
                          </div>
                          <div className="mt-auto pt-2 text-[10px] font-bold text-indigo-600 flex items-center gap-0.5">
                            Open Dashboard <ChevronRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* INGESTION STATE (NO BLUEPRINT YET) */}
            {!blueprint && !showPastList && (
              <motion.div 
                key="ingestor"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="h-full overflow-y-auto p-4 lg:p-8 bg-slate-50/50"
              >
                <div className="max-w-4xl mx-auto space-y-8 pb-12">
                  
                  {/* Banner information */}
                  <div className="bg-gradient-to-br from-indigo-900 to-indigo-950 p-6 md:p-8 rounded-3xl text-white shadow-xl relative overflow-hidden">
                    <div className="absolute -right-20 -top-20 w-48 h-48 bg-white/5 rounded-full blur-2xl" />
                    <div className="relative z-10 space-y-2 max-w-2xl">
                      <span className="px-2.5 py-0.5 bg-indigo-500/20 text-indigo-300 text-[10px] font-black uppercase rounded-full tracking-widest flex items-center gap-1.5 w-fit">
                        <Sparkles size={10} /> Grounded RAG Vector Engine
                      </span>
                      <h2 className="text-xl md:text-2xl font-black">AI Exam Blueprint Compiler</h2>
                      <p className="text-slate-300 font-semibold text-xs leading-relaxed">
                        Comparing your actual course syllabus topics against exam question patterns allows our grounded Gemini RAG engine to isolate estimated marking distributions, forecast predicted questions, and anchor study sessions.
                      </p>
                    </div>
                  </div>

                  {/* Input form */}
                  <div className="bg-white rounded-3xl border border-slate-100 p-6 md:p-8 shadow-sm flex flex-col gap-6">
                    
                    {/* Subject input */}
                    <div className="space-y-2">
                      <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Subject / Course Name</label>
                      <input
                        type="text"
                        value={subjectName}
                        onChange={(e) => setSubjectName(e.target.value)}
                        placeholder="e.g. Operating Systems, Thermodynamics, Economics I"
                        className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-semibold text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      
                      {/* Left: Syllabus Ingestor */}
                      <div className="space-y-4 flex flex-col">
                        <div className="flex justify-between items-center">
                          <label className="text-xs font-black text-slate-500 uppercase tracking-wider">1. Course Syllabus</label>
                          
                          {/* Note Loader */}
                          {notes.length > 0 && (
                            <select
                              value={selectedSyllabusNoteId}
                              onChange={handleSyllabusNoteChange}
                              className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border-0 outline-none rounded-lg p-1.5 max-w-[180px] cursor-pointer"
                            >
                              <option value="">-- Select Note Content --</option>
                              {notes.map(n => (
                                <option key={n.id} value={n.id}>{n.title}</option>
                              ))}
                            </select>
                          )}
                        </div>

                        <textarea
                          value={syllabusText}
                          onChange={(e) => setSyllabusText(e.target.value)}
                          placeholder="Paste the syllabus units, chapters, learning outcomes, or select an uploaded note above..."
                          className="w-full h-72 p-5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-medium text-xs text-slate-700 leading-relaxed resize-none"
                        />
                      </div>

                      {/* Right: PYQ Ingestor */}
                      <div className="space-y-4 flex flex-col">
                        <div className="flex justify-between items-center">
                          <label className="text-xs font-black text-slate-500 uppercase tracking-wider">2. Previous Year Questions</label>
                          
                          {/* Note Loader */}
                          {notes.length > 0 && (
                            <select
                              value={selectedPyqNoteId}
                              onChange={handlePyqNoteChange}
                              className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border-0 outline-none rounded-lg p-1.5 max-w-[180px] cursor-pointer"
                            >
                              <option value="">-- Select Note Content --</option>
                              {notes.map(n => (
                                <option key={n.id} value={n.id}>{n.title}</option>
                              ))}
                            </select>
                          )}
                        </div>

                        <textarea
                          value={pyqText}
                          onChange={(e) => setPyqText(e.target.value)}
                          placeholder="Paste previous questions, exam papers, or list historical exam concepts here..."
                          className="w-full h-72 p-5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-medium text-xs text-slate-700 leading-relaxed resize-none"
                        />
                      </div>

                    </div>

                    <button
                      onClick={handleGenerateBlueprint}
                      disabled={analyzing || !subjectName.trim() || !syllabusText.trim() || !pyqText.trim()}
                      className="w-full h-14 bg-slate-900 hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer mt-4"
                    >
                      {analyzing ? (
                        <>
                          <Loader2 className="animate-spin" size={20} />
                          Ingesting Documents & Grounding RAG Context...
                        </>
                      ) : (
                        <>
                          <Sparkles size={20} />
                          Generate Comparative Blueprint & Ingest RAG
                        </>
                      )}
                    </button>

                  </div>

                </div>
              </motion.div>
            )}

            {/* DASHBOARD & CHAT STATE (BLUEPRINT LOADED) */}
            {blueprint && (
              <div className="h-full flex flex-col">
                
                {/* Secondary Tab selector bar */}
                <div className="px-6 bg-white border-b border-[#E5E5DF] flex justify-between items-center shrink-0">
                  <div className="flex gap-6">
                    <button
                      onClick={() => setActiveTab('analysis')}
                      className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors ${
                        activeTab === 'analysis' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
                      }`}
                    >
                      Exam Blueprint Analysis
                      {activeTab === 'analysis' && (
                        <motion.div layoutId="tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
                      )}
                    </button>
                    <button
                      onClick={() => setActiveTab('chat')}
                      className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors ${
                        activeTab === 'chat' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
                      }`}
                    >
                      Grounded RAG Chat
                      {activeTab === 'chat' && (
                        <motion.div layoutId="tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
                      )}
                    </button>
                  </div>

                  <span className="text-[11px] font-mono text-[#1D4ED8] px-2.5 py-0.5 bg-[#EEF2FF] rounded border border-[#C7D2FE]">
                    RAG · {blueprint.subject}
                  </span>
                </div>

                {/* Main dynamic panel views */}
                <div className="flex-1 overflow-hidden bg-slate-50/50">
                  
                  {/* TAB 1: BLUEPRINT ANALYSIS */}
                  {activeTab === 'analysis' && (
                    <div className="h-full overflow-y-auto p-4 lg:p-8">
                      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8 pb-12">
                        
                        {/* Left column (2/3 width on large screens): Topic matrices */}
                        <div className="lg:col-span-2 space-y-6">
                          
                          {/* Unit priorities */}
                          <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm space-y-6">
                            <div>
                              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                                <ListTodo size={18} className="text-indigo-500" /> Syllabus Priority & Topic Mapping
                              </h3>
                              <p className="text-xs text-slate-500 font-medium mt-1">
                                High and Medium Yield units calculated directly from questions mapped to syllabus modules.
                              </p>
                            </div>

                            <div className="space-y-3">
                              {blueprint.units?.map((unit) => {
                                const isHigh = unit.priority === 'MUST STUDY';
                                const isMed = unit.priority === 'RECOMMENDED';
                                return (
                                  <div 
                                    key={unit.unitNumber || unit.title}
                                    className="p-4 bg-[#F8FAFC] border border-slate-100 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4"
                                  >
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                          Module {unit.unitNumber || '#'}
                                        </span>
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                          isHigh ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]' :
                                          isMed ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]' :
                                          'bg-[#F1F1EC] text-[#575752]'
                                        }`}>
                                          {unit.priority}
                                        </span>
                                      </div>
                                      <h4 className="font-bold text-slate-800 text-sm">{unit.title}</h4>
                                      <div className="flex flex-wrap gap-1.5 pt-1">
                                        {unit.keyFocusConcepts?.map((c: string, idx: number) => (
                                          <span key={idx} className="bg-white px-2 py-0.5 text-[9px] text-slate-500 font-bold border border-slate-100 rounded-md">
                                            {c}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                    <div className="flex md:flex-col items-start md:items-end justify-between md:justify-center shrink-0 border-t md:border-t-0 border-slate-200 pt-2.5 md:pt-0">
                                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Exam Occurrences</span>
                                      <span className="text-lg font-black text-slate-800">{unit.frequencyCount || 0} times</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Marking Scheme Insights */}
                          <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm space-y-4">
                            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                              <Brain size={18} className="text-indigo-500" /> Historical Marking Scheme Insights
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {blueprint.markingSchemeInsights?.map((insight: string, idx: number) => (
                                <div key={idx} className="p-4 bg-indigo-50/20 border border-indigo-50/50 rounded-2xl flex gap-3 text-slate-700 font-semibold text-xs leading-relaxed">
                                  <Check className="text-indigo-600 shrink-0 mt-0.5" size={16} />
                                  <span>{insight}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                        </div>

                        {/* Right column (1/3 width): Weightage metrics & predicted questions */}
                        <div className="space-y-6">
                          
                          {/* Marks distribution graph */}
                          <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm space-y-6">
                            <div>
                              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                                <Award size={18} className="text-indigo-500" /> Estimated Marks Weightage
                              </h3>
                              <p className="text-xs text-slate-500 font-medium mt-1">
                                Expected percentage weightage predicted per chapter/unit.
                              </p>
                            </div>

                            <div className="space-y-4">
                              {blueprint.units?.map((unit) => (
                                <div key={unit.title} className="space-y-1.5">
                                  <div className="flex justify-between text-xs font-bold text-slate-700">
                                    <span className="truncate pr-4">{unit.title}</span>
                                    <span className="text-indigo-600 shrink-0">{unit.estimatedWeightage || 0}%</span>
                                  </div>
                                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                    <div 
                                      className="h-full bg-indigo-600 rounded-full" 
                                      style={{ width: `${unit.estimatedWeightage || 0}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Predicted questions accordions */}
                          <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm space-y-4">
                            <div>
                              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                                <Sparkles size={18} className="text-indigo-500" /> Predicted High Yield Questions
                              </h3>
                              <p className="text-xs text-slate-500 font-medium mt-1">
                                Generated based on standard historical question mapping.
                              </p>
                            </div>

                            <div className="space-y-3">
                              {blueprint.predictions?.map((pred) => {
                                const isExpanded = expandedPredictionId === pred.id;
                                return (
                                  <div 
                                    key={pred.id} 
                                    className="border border-slate-100 rounded-2xl overflow-hidden shadow-sm"
                                  >
                                    <button
                                      onClick={() => setExpandedPredictionId(isExpanded ? null : pred.id)}
                                      className="w-full p-4 bg-slate-50 hover:bg-slate-100/50 transition-colors text-left flex justify-between items-center gap-4 cursor-pointer"
                                    >
                                      <div>
                                        <div className="flex items-center gap-2">
                                          <span className="bg-indigo-100 text-indigo-700 text-[8px] font-black uppercase px-2 py-0.5 rounded">
                                            {pred.estimatedMarks || 10} Marks
                                          </span>
                                          <span className="text-[9px] font-bold text-slate-400 uppercase truncate max-w-[120px]">
                                            {pred.unit}
                                          </span>
                                        </div>
                                        <h4 className="font-bold text-slate-800 text-xs mt-1.5 leading-relaxed">{pred.question}</h4>
                                      </div>
                                      <ChevronRight 
                                        size={16} 
                                        className={`text-slate-400 shrink-0 transform transition-transform ${isExpanded ? 'rotate-90' : ''}`} 
                                      />
                                    </button>

                                    <AnimatePresence>
                                      {isExpanded && (
                                        <motion.div
                                          initial={{ height: 0 }}
                                          animate={{ height: 'auto' }}
                                          exit={{ height: 0 }}
                                          className="overflow-hidden bg-white border-t border-slate-50"
                                        >
                                          <div className="p-4 space-y-2">
                                            <span className="text-[9px] font-black text-indigo-500 uppercase tracking-widest block">Master Model Solution</span>
                                            <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-100">
                                              <StructuredAIResponse content={pred.modelAnswer} compact />
                                            </div>
                                          </div>
                                        </motion.div>
                                      )}
                                    </AnimatePresence>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                        </div>

                      </div>
                    </div>
                  )}

                  {/* TAB 2: GROUNDED RAG CHAT */}
                  {activeTab === 'chat' && (
                    <div className="h-full flex flex-col md:flex-row overflow-hidden">
                      
                      {/* Left: Chat thread */}
                      <div className="flex-1 flex flex-col h-full bg-white relative">
                        
                        {/* Messages Scroller */}
                        <div 
                          ref={chatScrollRef}
                          className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4"
                        >
                          {chatMessages.map((msg) => {
                            const isMe = msg.role === 'user';
                            return (
                              <motion.div
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                key={msg.id}
                                className={`flex gap-3 ${isMe ? 'flex-row-reverse' : ''}`}
                              >
                                <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 mt-1 shadow-sm border border-white bg-indigo-50 flex items-center justify-center font-bold text-xs text-indigo-600">
                                  {isMe ? 'Me' : 'AI'}
                                </div>
                                <div className={`flex flex-col ${isMe ? 'items-end max-w-[85%] md:max-w-[70%]' : 'items-start max-w-[90%] md:max-w-[80%]'}`}>
                                  <div className={`p-4 rounded-2xl shadow-sm ${
                                    isMe ? 'bg-indigo-600 text-white rounded-tr-none text-xs font-semibold leading-relaxed whitespace-pre-line' : 'bg-slate-50 text-slate-700 border border-slate-100 rounded-tl-none'
                                  }`}>
                                    {isMe ? (
                                      msg.text
                                    ) : (
                                      <StructuredAIResponse content={msg.text} compact showCopyButton />
                                    )}
                                  </div>
                                </div>
                              </motion.div>
                            );
                          })}

                          {chatLoading && (
                            <div className="flex gap-3">
                              <div className="w-8 h-8 rounded-lg shrink-0 mt-1 bg-indigo-50 flex items-center justify-center font-bold text-xs text-indigo-600">
                                AI
                              </div>
                              <div className="p-4 rounded-2xl text-xs font-semibold leading-relaxed shadow-sm bg-slate-50 text-slate-500 border border-slate-100 rounded-tl-none flex items-center gap-2">
                                <Loader2 className="animate-spin text-indigo-600" size={14} />
                                Ingesting mapping vector context...
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Quick Prompts Helper Panel */}
                        <div className="px-4 py-2 border-t border-[#E5E5DF] bg-[#FBFBF9] flex gap-2 overflow-x-auto whitespace-nowrap scrollbar-none shrink-0">
                          <button
                            onClick={() => triggerQuickPrompt("Give me a mock exam question on the most critical unit")}
                            className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                          >
                            Practice High-Yield MCQ
                          </button>
                          <button
                            onClick={() => triggerQuickPrompt("What are the most critical formulas/theorems in this syllabus?")}
                            className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                          >
                            Show Critical Formulas
                          </button>
                          <button
                            onClick={() => triggerQuickPrompt("Explain the highest-weightage topic simply")}
                            className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                          >
                            Explain Top Topic
                          </button>
                        </div>

                        {/* Input bar */}
                        <form 
                          onSubmit={handleSendChatMessage}
                          className="p-4 border-t border-[#E2E8F0] flex gap-3 shrink-0"
                        >
                          <input
                            value={chatInput}
                            onChange={(e) => setChatInput(e.target.value)}
                            placeholder={`Ask study questions grounded in ${blueprint.subject}...`}
                            className="flex-1 px-4 h-12 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 transition-all font-semibold text-xs text-slate-700"
                          />
                          <button
                            id="chat-submit-btn"
                            type="submit"
                            disabled={!chatInput.trim() || chatLoading}
                            className="w-12 h-12 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-all disabled:opacity-50 shadow-md shadow-indigo-100 cursor-pointer shrink-0"
                          >
                            <Send size={16} />
                          </button>
                        </form>

                      </div>

                      {/* Right: Anchored Context Panel */}
                      <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-[#E2E8F0] bg-slate-50 flex flex-col p-6 gap-6 h-48 md:h-full overflow-y-auto shrink-0">
                        <div>
                          <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Grounding Anchor</span>
                          <h4 className="font-bold text-slate-800 text-sm mt-0.5">Comparative Data Source</h4>
                        </div>

                        <div className="space-y-4">
                          <div className="p-4 bg-white border border-slate-100 rounded-2xl shadow-sm space-y-2">
                            <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                              <FileText size={16} className="text-slate-400" /> Syllabus Grounded
                            </div>
                            <p className="text-[10px] text-slate-400 font-medium leading-relaxed line-clamp-3">
                              {blueprint.syllabusText?.substring(0, 150)}...
                            </p>
                          </div>

                          <div className="p-4 bg-white border border-slate-100 rounded-2xl shadow-sm space-y-2">
                            <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                              <FileText size={16} className="text-slate-400" /> PYQs Grounded
                            </div>
                            <p className="text-[10px] text-slate-400 font-medium leading-relaxed line-clamp-3">
                              {blueprint.pyqText?.substring(0, 150)}...
                            </p>
                          </div>
                        </div>

                        <div className="mt-auto p-4 bg-indigo-50/50 border border-indigo-100 rounded-2xl text-[10px] font-semibold text-slate-500 leading-relaxed flex gap-2">
                          <AlertTriangle className="text-indigo-600 shrink-0" size={14} />
                          <span>Gemini Flash is strictly instructed to reject questions outside of these syllabus & PYQ coordinates.</span>
                        </div>
                      </div>

                    </div>
                  )}

                </div>

              </div>
            )}

          </AnimatePresence>
        </div>

      </main>
    </div>
  );
}

export default function BlueprintPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <BlueprintContent />
    </Suspense>
  );
}
