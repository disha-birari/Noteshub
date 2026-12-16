"use client";

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import {
  normalizeQuizScoreOutOf5,
  recordExternalQuizProgress,
  resolveUserProfile,
  updateActivityStats,
  updateUnitProgress,
} from '@/lib/curriculumData';
import { generateAI } from '@/lib/aiClient';
import {
  createSM2Card,
  saveDeckCardReview,
  SM2Card,
  upsertSM2CardsInDeck,
} from '@/lib/spacedRepetition';
import { toast } from 'sonner';
import { resolveNoteStudyText } from '@/lib/storage';
import { useMounted } from '@/hooks/useMounted';
import { 
  FileText, 
  Sparkles, 
  ArrowLeft, 
  Clipboard, 
  Check, 
  Loader2, 
  Layers, 
  Flame, 
  Award,
  ChevronRight, 
  ChevronLeft,
  BookOpen,
  HelpCircle,
  X,
  RefreshCw,
  CheckCircle,
  Info,
  Send
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface Question {
  question: string;
  choices: string[];
  correctIndex: number;
  rationale: string;
}

interface NoteInfo {
  title?: string;
  subject?: string;
  branch?: string;
  semester?: string;
  description?: string;
}

interface WorkspaceChatMsg {
  id: string;
  role: string;
  text: string;
}

function WorkspaceContent() {
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId');
  const queryTopic = searchParams.get('topic');
  const fromPyq = searchParams.get('from') === 'pyq';
  const pyqSubject = searchParams.get('subject');
  const initialTab = searchParams.get('tab') || (fromPyq ? 'quiz' : 'summary');
  const subjectId = searchParams.get('subjectId');
  const unitId = searchParams.get('unitId');
  const router = useRouter();
  const { user } = useAuth();

  // Core App States
  const mounted = useMounted();
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [loadingNote, setLoadingNote] = useState(false);
  const [rawText, setRawText] = useState('');
  const [noteInfo, setNoteInfo] = useState<NoteInfo | null>(null);

  // Tab 1: Summarizer States
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [summary, setSummary] = useState('');
  const [summaryStyle, setSummaryStyle] = useState<'comprehensive' | 'cheatsheet' | 'concepts'>('comprehensive');
  const [summaryCopied, setSummaryCopied] = useState(false);

  // Tab 2: Flashcard States
  const [generatingCards, setGeneratingCards] = useState(false);
  const [flashcards, setFlashcards] = useState<{ front: string; back: string }[]>([]);
  const [currentCardIdx, setCurrentCardIdx] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [masteredIds, setMasteredIds] = useState<number[]>([]);
  const [reviewIds, setReviewIds] = useState<number[]>([]);
  const [sm2Cards, setSm2Cards] = useState<SM2Card[]>([]);

  // Tab 3: Quiz States
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuizIdx, setCurrentQuizIdx] = useState(0);
  const [selectedQuizAns, setSelectedQuizAns] = useState<number | null>(null);
  const [isQuizAnsCheck, setIsQuizAnsCheck] = useState(false);
  const [quizScore, setQuizScore] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);
  const [userAnswersLog, setUserAnswersLog] = useState<number[]>([]);

  // Tab 4: AI Tutor Chat States
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<WorkspaceChatMsg[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Fetch Source Note details
  useEffect(() => {
    if (!mounted) return;

    const loadSourceData = async () => {
      if (noteId) {
        setLoadingNote(true);
        try {
          const docRef = doc(db, 'notes', noteId);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const data = docSnap.data();
            setNoteInfo(data);
            const fullText = await resolveNoteStudyText({
              id: noteId,
              url: data.url as string | undefined,
              fileName: data.fileName as string | undefined,
              fileType: data.fileType as string | undefined,
              description: data.description as string | undefined,
            });

            const initialText = `Subject: ${data.subject || ''}
Title: ${data.title || ''}
Branch: ${data.branch || ''}
Semester: ${data.semester || ''}
Description: ${fullText || 'Syllabus and study notes on ' + data.title + '.'}`;

            setRawText(initialText);
          }
        } catch (error) {
          console.error("Error loading note:", error);
        } finally {
          setLoadingNote(false);
        }
      } else if (fromPyq && typeof window !== 'undefined') {
        const rawSeed = sessionStorage.getItem('noteshub_pyq_mock_seed');
        if (rawSeed) {
          try {
            const parsed = JSON.parse(rawSeed) as { subject?: string; text?: string };
            if (parsed.text) {
              setRawText(parsed.text);
              setNoteInfo({
                title: `${parsed.subject || pyqSubject || 'Subject'} (High-Yield PYQ)`,
                subject: parsed.subject || pyqSubject || 'Exam',
              });
              setActiveTab('quiz');
              return;
            }
          } catch {
            // fallback below
          }
        }
        if (pyqSubject) {
          setRawText(`High-Yield PYQ Mock Exam Topics for ${pyqSubject}`);
          setActiveTab('quiz');
        }
      } else if (queryTopic) {
        setRawText(`Topic: ${queryTopic}\nCore conceptual study content and exam mapping regarding ${queryTopic}.`);
      }
    };

    loadSourceData();
  }, [noteId, queryTopic, fromPyq, pyqSubject, mounted]);

  // Auto-scroll chat scroller
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

  // ==========================================
  // TAB 1: SUMMARY ENGINE
  // ==========================================
  const handleGenerateSummary = async () => {
    if (!rawText.trim()) return;

    setGeneratingSummary(true);
    setSummary('');
    
    try {
      let promptText = rawText;
      if (summaryStyle === 'cheatsheet') {
        promptText += "\n\nFormat output strictly as a highly condensed, quick-revision CHEATSHEET. Focus heavily on lists of important formulas, theorems, quick definitions, and key exam parameters.";
      } else if (summaryStyle === 'concepts') {
        promptText += "\n\nFormat output strictly as a CONCEPT SHEET. Outline core conceptual blocks, hierarchy, design criteria, and visual relationships. Use clear sections, subtitles, and structured bullet points.";
      } else {
        promptText += "\n\nFormat output as a detailed, comprehensive study summary. Structure it with clear definitions, core explanations, and exam preparation tips.";
      }

      const result = await generateAI({
        type: 'summary',
        text: promptText
      });
      setSummary(String(result));
      if (user && subjectId && unitId) {
        const { branch, semester } = await resolveUserProfile(user.uid);
        await updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'notes');
      } else if (user) {
        await updateActivityStats(user.uid, 'notes');
      }
    } catch (error: unknown) {
      console.error("Error generating summary:", error);
      setSummary(error instanceof Error ? error.message : "Failed to generate summary. Please try again.");
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handleCopySummary = () => {
    if (!summary) return;
    navigator.clipboard.writeText(summary);
    setSummaryCopied(true);
    setTimeout(() => setSummaryCopied(false), 2000);
  };

  // ==========================================
  // TAB 2: FLASHCARD ENGINE
  // ==========================================
  const handleGenerateCards = async () => {
    if (!rawText.trim()) return;

    setGeneratingCards(true);
    setFlashcards([]);
    setCurrentCardIdx(0);
    setIsCardFlipped(false);
    setMasteredIds([]);
    setReviewIds([]);

    try {
      const cards = await generateAI({
        type: 'flashcards',
        text: rawText
      });
      if (Array.isArray(cards)) {
        setFlashcards(cards);
        if (user) {
          const deckId = noteId || subjectId || 'workspace_deck';
          const created = (cards as Array<{ front: string; back: string }>).map((c, idx) =>
            createSM2Card(c.front, c.back, undefined, `${deckId}_${idx}_${c.front.slice(0, 12).replace(/\W+/g, '')}`)
          );
          setSm2Cards(created);
          void upsertSM2CardsInDeck(
            user.uid,
            deckId,
            {
              title: noteInfo?.title || queryTopic || 'Study Flashcards',
              subject: noteInfo?.subject || queryTopic || 'General',
              ...(noteId ? { noteId } : {}),
            },
            created
          );
        }
      } else {
        throw new Error("Invalid format returned by AI.");
      }
    } catch (error: unknown) {
      console.error("Error generating flashcards:", error);
      toast.error(error instanceof Error ? error.message : 'Failed to generate flashcards. Please try again.');
    } finally {
      setGeneratingCards(false);
    }
  };

  const handleNextCard = () => {
    if (currentCardIdx < flashcards.length - 1) {
      setIsCardFlipped(false);
      setTimeout(() => {
        setCurrentCardIdx(currentCardIdx + 1);
      }, 150);
    }
  };

  const handlePrevCard = () => {
    if (currentCardIdx > 0) {
      setIsCardFlipped(false);
      setTimeout(() => {
        setCurrentCardIdx(currentCardIdx - 1);
      }, 150);
    }
  };

  const markCardMastered = (idx: number) => {
    setReviewIds(prev => prev.filter(i => i !== idx));
    if (!masteredIds.includes(idx)) {
      setMasteredIds(prev => [...prev, idx]);
    }
    if (user) {
      const deckId = noteId || subjectId || 'workspace_deck';
      const card = sm2Cards[idx];
      if (card) {
        void saveDeckCardReview(user.uid, deckId, card.id, 5);
      }
      if (subjectId && unitId) {
        void resolveUserProfile(user.uid).then(({ branch, semester }) =>
          updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'flashcards')
        );
      } else {
        void updateActivityStats(user.uid, 'flashcards');
      }
    }
    handleNextCard();
  };

  const markCardReview = (idx: number) => {
    setMasteredIds(prev => prev.filter(i => i !== idx));
    if (!reviewIds.includes(idx)) {
      setReviewIds(prev => [...prev, idx]);
    }
    if (user) {
      const deckId = noteId || subjectId || 'workspace_deck';
      const card = sm2Cards[idx];
      if (card) {
        void saveDeckCardReview(user.uid, deckId, card.id, 2);
      }
      if (subjectId && unitId) {
        void resolveUserProfile(user.uid).then(({ branch, semester }) =>
          updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'flashcards')
        );
      } else {
        void updateActivityStats(user.uid, 'flashcards');
      }
    }
    handleNextCard();
  };

  // ==========================================
  // TAB 3: QUIZ ENGINE
  // ==========================================
  const handleGenerateQuiz = async () => {
    if (!rawText.trim()) return;

    setGeneratingQuiz(true);
    setQuestions([]);
    setCurrentQuizIdx(0);
    setSelectedQuizAns(null);
    setIsQuizAnsCheck(false);
    setQuizScore(0);
    setQuizFinished(false);
    setUserAnswersLog([]);

    try {
      const generatedQuestions = await generateAI({
        type: 'quiz',
        text: rawText
      });
      if (Array.isArray(generatedQuestions)) {
        setQuestions(generatedQuestions);
      } else {
        throw new Error("Invalid format returned by AI.");
      }
    } catch (error: unknown) {
      console.error("Error generating quiz:", error);
      toast.error(error instanceof Error ? error.message : 'Failed to generate quiz questions. Please try again.');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleSelectQuizAns = (idx: number) => {
    if (isQuizAnsCheck) return;
    setSelectedQuizAns(idx);
  };

  const handleSubmitQuizAns = () => {
    if (selectedQuizAns === null || isQuizAnsCheck) return;

    const currentQuestion = questions[currentQuizIdx];
    const correct = selectedQuizAns === currentQuestion.correctIndex;
    
    if (correct) {
      setQuizScore(prev => prev + 1);
    }
    
    setUserAnswersLog(prev => [...prev, selectedQuizAns]);
    setIsQuizAnsCheck(true);
  };

  const handleNextQuizQuestion = () => {
    if (currentQuizIdx < questions.length - 1) {
      setCurrentQuizIdx(prev => prev + 1);
      setSelectedQuizAns(null);
      setIsQuizAnsCheck(false);
    } else {
      setQuizFinished(true);
      if (user && subjectId && unitId) {
        const scoreOutOf5 = normalizeQuizScoreOutOf5(quizScore, questions.length);
        void resolveUserProfile(user.uid).then(({ branch, semester }) =>
          updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'quiz', scoreOutOf5)
        );
      } else if (user) {
        void recordExternalQuizProgress(
          user.uid,
          quizScore,
          questions.length,
          noteInfo?.subject || queryTopic || undefined
        );
      }
    }
  };

  const getQuizGrade = (score: number, total: number) => {
    const ratio = score / total;
    if (ratio === 1) return { label: "Perfect Score! 🌟", sub: "Excellent mastery of the course syllabus." };
    if (ratio >= 0.8) return { label: "Grade A! 📚", sub: "Superb preparation for the actual exam." };
    if (ratio >= 0.6) return { label: "Grade B! 👍", sub: "Good grasp, but review your rationales." };
    return { label: "Needs Review 🔁", sub: "Re-read notes and try the quiz again." };
  };

  // ==========================================
  // TAB 4: GROUNDED AI TUTOR CHAT
  // ==========================================
  const sendWorkspaceChat = async (userMsg: string) => {
    if (!userMsg.trim() || !rawText.trim() || chatLoading) return;

    setChatInput('');
    setChatMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', text: userMsg }]);
    setChatLoading(true);

    try {
      const systemInstruction = `You are an expert, supportive AI study coach. Ground all your explanations, practices, and calculations strictly in the provided Study Material content. 
      Format your explanations cleanly using clear markdown bold sections, highlights, and conceptual summaries.
      If the student asks a question unrelated to the study material coordinates, politely remind them that your tutor scope is locked to grounding this specific note.
      
      Study Material Content:
      ${rawText}`;

      const result = await generateAI({
        type: 'chat',
        systemInstruction,
        history: chatMessages,
        message: userMsg
      });
      setChatMessages(prev => [...prev, { id: Date.now().toString(), role: 'model', text: String(result) }]);
    } catch (err: unknown) {
      console.error("AI Tutor query failed:", err);
      const message = err instanceof Error ? err.message : "Sorry, I had trouble contacting my grounding services. Please try again.";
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
    await sendWorkspaceChat(chatInput.trim());
  };

  const triggerQuickPrompt = (text: string) => {
    void sendWorkspaceChat(text);
  };

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      {/* Global flip styles */}
      <style jsx global>{`
        .flip-container {
          perspective: 1000px;
        }
        .flip-card-inner {
          position: relative;
          width: 100%;
          height: 100%;
          text-align: center;
          transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1);
          transform-style: preserve-3d;
        }
        .flip-card-inner.flipped {
          transform: rotateY(180deg);
        }
        .flip-card-front, .flip-card-back {
          position: absolute;
          width: 100%;
          height: 100%;
          -webkit-backface-visibility: hidden;
          backface-visibility: hidden;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          padding: 2rem;
          border-radius: 1.5rem;
        }
        .flip-card-back {
          transform: rotateY(180deg);
        }
      `}</style>

      <main className="flex-1 lg:ml-64 flex flex-col h-screen pt-14 lg:pt-0 overflow-hidden">
        
        {/* Workspace Top Header */}
        <header className="px-6 py-4 bg-[#FBFBF9] border-b border-[#E5E5DF] flex justify-between items-center shrink-0 z-10">
          <div className="flex items-center gap-3.5">
            <button 
              onClick={() => router.push('/dashboard/ai-tools')}
              className="p-2 hover:bg-[#F1F1EC] rounded-lg transition-colors text-[#575752] hover:text-[#141413] cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-9 h-9 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center font-bold text-sm">
              {noteInfo?.title ? noteInfo.title.charAt(0) : (queryTopic ? queryTopic.charAt(0) : 'S')}
            </div>
            <div>
              <h1 className="text-base font-bold text-[#141413]">
                {noteInfo?.title || queryTopic || 'AI Study Suite'}
              </h1>
              <p className="text-xs text-[#575752] font-mono">
                {noteInfo?.subject || 'Dynamic revision workspace'}
              </p>
            </div>
          </div>

          <span className="text-[11px] font-mono text-[#575752] px-2.5 py-1 bg-white rounded-md border border-[#E5E5DF]">
            Study Workspace
          </span>
        </header>

        {/* Tab Selection Bar */}
        <div className="px-6 bg-white border-b border-[#E5E5DF] flex justify-between items-center shrink-0">
          <div className="flex gap-6 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setActiveTab('summary')}
              className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'summary' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
              }`}
            >
              Summary &amp; Cheatsheet
              {activeTab === 'summary' && (
                <motion.div layoutId="workspace-tab-bar" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('flashcards')}
              className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'flashcards' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
              }`}
            >
              3D Flashcards
              {activeTab === 'flashcards' && (
                <motion.div layoutId="workspace-tab-bar" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('quiz')}
              className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'quiz' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
              }`}
            >
              Practice Quiz
              {activeTab === 'quiz' && (
                <motion.div layoutId="workspace-tab-bar" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('chat')}
              className={`py-3.5 text-xs font-semibold relative cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === 'chat' ? 'text-[#141413]' : 'text-[#8A8A83] hover:text-[#141413]'
              }`}
            >
              Grounded AI Tutor
              {activeTab === 'chat' && (
                <motion.div layoutId="workspace-tab-bar" className="absolute bottom-0 inset-x-0 h-0.5 bg-[#1D4ED8]" />
              )}
            </button>
          </div>
        </div>

        {/* Sync Panel Display */}
        <div className="flex-1 overflow-hidden relative bg-slate-50/50">
          {loadingNote ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-12 gap-3 text-center">
              <Loader2 className="animate-spin text-indigo-600 shrink-0" size={40} />
              <p className="text-sm font-bold text-slate-500">Loading source note context...</p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              
              {/* TAB 1: SUMMARY ENGINE */}
              {activeTab === 'summary' && (
                <motion.div
                  key="summary-tab"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="h-full flex flex-col md:flex-row overflow-hidden"
                >
                  {/* Left: Notes source input */}
                  <div className="w-full md:w-[40%] bg-white border-r border-[#E2E8F0] flex flex-col overflow-y-auto p-6 gap-6 shrink-0">
                    <div>
                      <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Workspace Context</span>
                      <h2 className="text-base font-bold text-slate-800 mt-0.5">Edit Study Source</h2>
                      <p className="text-xs text-slate-400 font-medium">Fine-tune the note content. Changes will sync across all other tabs instantly.</p>
                    </div>

                    <textarea
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      placeholder="Paste your study notes or type study concepts here..."
                      className="w-full flex-1 min-h-[220px] p-5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-semibold text-xs text-slate-700 leading-relaxed resize-none shadow-inner"
                    />

                    <div className="space-y-3">
                      <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Format Format Style</label>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          onClick={() => setSummaryStyle('comprehensive')}
                          className={`p-3 border rounded-xl flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                            summaryStyle === 'comprehensive'
                              ? 'border-indigo-600 bg-indigo-50/50 text-indigo-600'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                          }`}
                        >
                          <BookOpen size={16} />
                          <span className="text-[9px] font-black uppercase tracking-wider">Standard</span>
                        </button>
                        <button
                          onClick={() => setSummaryStyle('cheatsheet')}
                          className={`p-3 border rounded-xl flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                            summaryStyle === 'cheatsheet'
                              ? 'border-violet-600 bg-violet-50/50 text-violet-600'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                          }`}
                        >
                          <Flame size={16} />
                          <span className="text-[9px] font-black uppercase tracking-wider">Cheatsheet</span>
                        </button>
                        <button
                          onClick={() => setSummaryStyle('concepts')}
                          className={`p-3 border rounded-xl flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                            summaryStyle === 'concepts'
                              ? 'border-emerald-600 bg-emerald-50/50 text-emerald-600'
                              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                          }`}
                        >
                          <Layers size={16} />
                          <span className="text-[9px] font-black uppercase tracking-wider">Concepts</span>
                        </button>
                      </div>
                    </div>

                    <button
                      onClick={handleGenerateSummary}
                      disabled={generatingSummary || !rawText.trim()}
                      className="w-full h-14 bg-slate-900 hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                    >
                      {generatingSummary ? (
                        <>
                          <Loader2 className="animate-spin" size={20} />
                          Generating bullet points...
                        </>
                      ) : (
                        <>
                          <Sparkles size={20} />
                          Generate AI Summary
                        </>
                      )}
                    </button>
                  </div>

                  {/* Right: Results Render */}
                  <div className="flex-1 overflow-y-auto p-6 md:p-10 flex flex-col gap-6 relative">
                    
                    {summary && (
                      <button
                        onClick={handleCopySummary}
                        className="absolute top-6 right-6 px-4 py-2 border border-[#E2E8F0] bg-white rounded-xl text-[10px] font-black uppercase tracking-widest text-[#64748B] hover:text-[#1E293B] hover:bg-slate-50 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm z-10"
                      >
                        {summaryCopied ? <Check size={12} className="text-green-500" /> : <Clipboard size={12} />}
                        {summaryCopied ? 'Copied!' : 'Copy Summary'}
                      </button>
                    )}

                    <AnimatePresence mode="wait">
                      {generatingSummary ? (
                        <motion.div
                          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                          className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-4"
                        >
                          <div className="w-16 h-16 bg-indigo-50 border border-indigo-100 rounded-3xl flex items-center justify-center text-indigo-600 animate-spin">
                            <Loader2 size={32} />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-slate-800">Generating AI Summary</h3>
                            <p className="text-xs text-slate-400 font-semibold mt-1">Grounded vector summarization active...</p>
                          </div>
                        </motion.div>
                      ) : summary ? (
                        <motion.div
                          initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }}
                          className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-6"
                        >
                          <div className="flex justify-between items-center border-b border-slate-50 pb-4">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                                <Award size={16} />
                              </div>
                              <span className="text-xs font-bold text-[#1E293B]">AI-Generated Results</span>
                            </div>
                            <span className="text-[8px] font-black text-indigo-500 uppercase tracking-widest px-2.5 py-1 bg-indigo-50 rounded-full">
                              {summaryStyle} summary
                            </span>
                          </div>
                          <div className="text-left">
                            <StructuredAIResponse content={summary} />
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                          className="flex-1 flex flex-col items-center justify-center text-center p-8 max-w-md mx-auto gap-4"
                        >
                          <div className="w-16 h-16 bg-slate-100 border border-slate-200 rounded-3xl flex items-center justify-center text-slate-300 mx-auto">
                            <FileText size={32} />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-slate-800">No Summary Compiled Yet</h3>
                            <p className="text-xs text-slate-400 font-medium mt-1">
                              Modify your source study text on the left, select a target style, and click &quot;Generate AI Summary&quot;!
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}

              {/* TAB 2: ACTIVE 3D FLASHCARDS */}
              {activeTab === 'flashcards' && (
                <motion.div
                  key="flashcards-tab"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="h-full overflow-y-auto p-4 md:p-8 flex flex-col items-center justify-center"
                >
                  <AnimatePresence mode="wait">
                    {generatingCards ? (
                      <motion.div
                        key="cards-loading"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="flex flex-col items-center justify-center p-12 gap-3 text-center"
                      >
                        <Loader2 className="animate-spin text-violet-600" size={40} />
                        <p className="text-sm font-bold text-slate-500">Creating active recall 3D deck...</p>
                      </motion.div>
                    ) : flashcards.length > 0 ? (
                      <motion.div
                        key="cards-active"
                        initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                        className="w-full max-w-md flex flex-col gap-6"
                      >
                        {/* Score Badges */}
                        <div className="flex justify-between items-center bg-white border border-slate-100 rounded-2xl px-6 py-4 shadow-sm">
                          <span className="text-[10px] font-black text-slate-400 tracking-wider">ACTIVE RECALL SCOREBOARD</span>
                          <div className="flex items-center gap-3 text-[10px] font-black uppercase">
                            <span className="px-2.5 py-1 bg-green-50 text-green-600 rounded-full border border-green-100">
                              Mastered: {masteredIds.length}
                            </span>
                            <span className="px-2.5 py-1 bg-amber-50 text-amber-600 rounded-full border border-amber-100">
                              Review: {reviewIds.length}
                            </span>
                          </div>
                        </div>

                        {/* 3D Flip Card */}
                        <div 
                          onClick={() => setIsCardFlipped(!isCardFlipped)}
                          className="flip-container w-full aspect-[4/3] min-h-[280px] md:min-h-[300px] cursor-pointer"
                        >
                          <div className={`flip-card-inner border border-slate-100 shadow-xl ${isCardFlipped ? 'flipped' : ''}`}>
                            {/* Front Side */}
                            <div className="flip-card-front bg-gradient-to-br from-[#1E293B] to-slate-900 text-white relative">
                              <span className="absolute top-6 left-6 text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                <Sparkles size={11} className="text-violet-400 animate-pulse" />
                                Concept Check
                              </span>
                              <span className="absolute top-6 right-6 text-[10px] font-bold text-slate-500">
                                Card {currentCardIdx + 1} of {flashcards.length}
                              </span>
                              <h2 className="text-base md:text-lg font-black max-w-xs text-center leading-relaxed px-4">
                                {flashcards[currentCardIdx].front}
                              </h2>
                              <span className="absolute bottom-6 text-[9px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5 animate-pulse">
                                <RefreshCw size={11} /> Tap Card to Flip
                              </span>
                            </div>

                            {/* Back Side */}
                            <div className="flip-card-back bg-white text-slate-700 relative border border-slate-100">
                              <span className="absolute top-6 left-6 text-[9px] font-black text-indigo-500 uppercase tracking-widest flex items-center gap-1.5">
                                <CheckCircle size={11} />
                                Explanation
                              </span>
                              <span className="absolute top-6 right-6 text-[10px] font-bold text-slate-400">
                                Card {currentCardIdx + 1} of {flashcards.length}
                              </span>
                              <div className="max-w-xs text-center overflow-y-auto max-h-[70%] font-semibold text-xs leading-relaxed px-4">
                                {flashcards[currentCardIdx].back}
                              </div>
                              <span className="absolute bottom-6 text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                Tap Card to Show Question
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Card Controllers */}
                        <div className="flex justify-between items-center gap-4">
                          <button
                            onClick={handlePrevCard}
                            disabled={currentCardIdx === 0}
                            className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:shadow-md transition-all cursor-pointer"
                          >
                            <ChevronLeft size={20} />
                          </button>

                          <div className="flex-1 flex gap-3">
                            <button
                              onClick={() => markCardReview(currentCardIdx)}
                              className="flex-1 h-12 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1 transition-all cursor-pointer shadow-sm"
                            >
                              Review 🔁
                            </button>
                            <button
                              onClick={() => markCardMastered(currentCardIdx)}
                              className="flex-1 h-12 border border-green-200 bg-green-50 hover:bg-green-100 text-green-700 font-bold rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1 transition-all cursor-pointer shadow-sm"
                            >
                              Mastered ✅
                            </button>
                          </div>

                          <button
                            onClick={handleNextCard}
                            disabled={currentCardIdx === flashcards.length - 1}
                            className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:shadow-md transition-all cursor-pointer"
                          >
                            <ChevronRight size={20} />
                          </button>
                        </div>

                        {/* Completion Banner */}
                        {masteredIds.length + reviewIds.length === flashcards.length && (
                          <motion.div
                            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1 }}
                            className="p-4 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-2xl text-center text-[11px] font-bold leading-relaxed flex flex-col gap-2 shadow-sm"
                          >
                            🎉 Perfect! You reviewed all flashcards in this deck!
                            <button
                              onClick={handleGenerateCards}
                              className="mx-auto w-fit px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-[9px] uppercase font-black tracking-wider flex items-center gap-1 cursor-pointer hover:bg-indigo-700 transition-colors"
                            >
                              Reset Deck <RefreshCw size={9} />
                            </button>
                          </motion.div>
                        )}
                      </motion.div>
                    ) : (
                      <motion.div
                        key="cards-empty"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                        className="w-full max-w-md bg-white border border-slate-100 rounded-3xl p-8 shadow-sm flex flex-col gap-6 text-center"
                      >
                        <div className="w-16 h-16 bg-violet-50 text-violet-600 rounded-3xl flex items-center justify-center mx-auto border border-violet-100">
                          <Layers size={28} />
                        </div>
                        <div className="space-y-2">
                          <h2 className="text-xl font-bold text-slate-800">AI Flashcard Deck Creator</h2>
                          <p className="text-xs text-slate-500 font-medium leading-relaxed max-w-sm mx-auto">
                            Generate a deck of double-sided active recall cards grounded dynamically in this note context.
                          </p>
                        </div>
                        <button
                          onClick={handleGenerateCards}
                          className="w-full h-14 bg-slate-900 hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                        >
                          <Sparkles size={18} /> Generate 3D Flashcards
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}

              {/* TAB 3: QUIZ PRACTICE ENGINE */}
              {activeTab === 'quiz' && (
                <motion.div
                  key="quiz-tab"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="h-full overflow-y-auto p-4 md:p-8 flex flex-col items-center justify-center"
                >
                  <AnimatePresence mode="wait">
                    {generatingQuiz ? (
                      <motion.div
                        key="quiz-loading"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="flex flex-col items-center justify-center p-12 gap-3 text-center"
                      >
                        <Loader2 className="animate-spin text-emerald-600" size={40} />
                        <p className="text-sm font-bold text-slate-500">Creating custom mock exam questions...</p>
                      </motion.div>
                    ) : questions.length > 0 && !quizFinished ? (
                      
                      // Active Graded quiz panel
                      <motion.div
                        key="quiz-active"
                        initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                        className="w-full max-w-md flex flex-col gap-6"
                      >
                        <div className="flex justify-between items-center bg-white border border-slate-100 rounded-2xl px-6 py-4 shadow-sm">
                          <span className="text-[10px] font-black text-slate-400">
                            QUESTION {currentQuizIdx + 1} OF {questions.length}
                          </span>
                          <span className="text-[10px] font-black text-slate-500 uppercase">
                            Correct: {quizScore}/{currentQuizIdx + (isQuizAnsCheck ? 1 : 0)}
                          </span>
                        </div>

                        <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-md flex flex-col gap-5">
                          <div className="flex gap-2.5">
                            <div className="w-7 h-7 bg-indigo-50 text-indigo-600 font-bold text-xs rounded-lg flex items-center justify-center shrink-0">
                              Q{currentQuizIdx + 1}
                            </div>
                            <h2 className="text-sm font-black text-slate-900 leading-snug">
                              {questions[currentQuizIdx].question}
                            </h2>
                          </div>

                          <div className="flex flex-col gap-2">
                            {questions[currentQuizIdx].choices.map((choice, idx) => {
                              const isSelected = selectedQuizAns === idx;
                              const isCorrect = idx === questions[currentQuizIdx].correctIndex;
                              
                              let btnClass = 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50';
                              let badge = null;

                              if (isQuizAnsCheck) {
                                if (isCorrect) {
                                  btnClass = 'border-green-300 bg-green-50/50 text-green-700 font-bold';
                                  badge = <Check size={14} className="text-green-600" />;
                                } else if (isSelected) {
                                  btnClass = 'border-red-300 bg-red-50/50 text-red-700 font-bold';
                                  badge = <X size={14} className="text-red-600" />;
                                } else {
                                  btnClass = 'border-slate-100 bg-slate-50/50 opacity-60';
                                }
                              } else if (isSelected) {
                                btnClass = 'border-indigo-500 bg-indigo-50/50 text-indigo-700 ring-2 ring-indigo-500/20';
                              }

                              return (
                                <button
                                  key={idx}
                                  disabled={isQuizAnsCheck}
                                  onClick={() => handleSelectQuizAns(idx)}
                                  className={`w-full p-4 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between cursor-pointer transition-all ${btnClass}`}
                                >
                                  <span>{choice}</span>
                                  {badge}
                                </button>
                              );
                            })}
                          </div>

                          {/* Rationale drop-down */}
                          <AnimatePresence>
                            {isQuizAnsCheck && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                                className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex gap-3 text-[11px] font-semibold text-slate-600 leading-relaxed"
                              >
                                <Info size={16} className="text-indigo-500 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-bold text-slate-800 uppercase block mb-1">AI Explanation</span>
                                  {questions[currentQuizIdx].rationale}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          <div className="pt-4 border-t border-slate-50 flex justify-end">
                            {!isQuizAnsCheck ? (
                              <button
                                onClick={handleSubmitQuizAns}
                                disabled={selectedQuizAns === null}
                                className="h-11 px-5 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer shadow-sm"
                              >
                                Check Answer <ChevronRight size={12} />
                              </button>
                            ) : (
                              <button
                                onClick={handleNextQuizQuestion}
                                className="h-11 px-5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1 transition-all cursor-pointer shadow-sm"
                              >
                                {currentQuizIdx < questions.length - 1 ? 'Next Question' : 'Finish Quiz'} <ChevronRight size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    ) : quizFinished ? (
                      
                      // Scorecard Summary Page
                      <motion.div
                        key="quiz-finished"
                        initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                        className="w-full max-w-xl flex flex-col gap-6"
                      >
                        <div className="bg-white border border-slate-100 rounded-3xl p-8 shadow-xl text-center flex flex-col items-center gap-6">
                          <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shadow-inner">
                            <Award size={32} />
                          </div>
                          <div className="space-y-1.5">
                            <h2 className="text-2xl font-black text-slate-800">
                              {getQuizGrade(quizScore, questions.length).label}
                            </h2>
                            <p className="text-xs font-semibold text-slate-400">
                              {getQuizGrade(quizScore, questions.length).sub}
                            </p>
                          </div>

                          <div className="w-full py-5 bg-slate-50 border border-slate-100 rounded-2xl grid grid-cols-2 gap-4">
                            <div>
                              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Score percentage</span>
                              <span className="text-2xl font-black text-[#1E293B] mt-1 block">{(quizScore / questions.length) * 100}%</span>
                            </div>
                            <div>
                              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Correct questions</span>
                              <span className="text-2xl font-black text-emerald-600 mt-1 block">{quizScore} / {questions.length}</span>
                            </div>
                          </div>

                          <button
                            onClick={handleGenerateQuiz}
                            className="w-full h-13 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl flex items-center justify-center gap-1.5 shadow-md shadow-indigo-100 cursor-pointer"
                          >
                            <RefreshCw size={14} /> Retake Practice Exam
                          </button>
                        </div>

                        {/* Explanations checklists */}
                        <h3 className="text-base font-bold text-slate-800">Concept Explanations Review</h3>
                        <div className="space-y-4">
                          {questions.map((q, idx) => {
                            const uAns = userAnswersLog[idx];
                            const correctIdx = q.correctIndex;
                            const isCorrect = uAns === correctIdx;
                            return (
                              <div key={idx} className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex flex-col gap-2.5 text-left">
                                <div className="flex justify-between items-center border-b border-slate-50 pb-2">
                                  <span className="text-[9px] font-black text-slate-400 uppercase">Question {idx + 1}</span>
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                    isCorrect ? 'bg-green-50 text-green-600 border border-green-200' : 'bg-rose-50 text-rose-600 border border-rose-200'
                                  }`}>
                                    {isCorrect ? 'Correct' : 'Incorrect'}
                                  </span>
                                </div>
                                <h4 className="font-bold text-xs text-[#1E293B] leading-relaxed">{q.question}</h4>
                                <p className="text-[11px] font-semibold text-slate-500">
                                  <span className="font-bold text-slate-700">Correct Answer:</span> {q.choices[correctIdx]}
                                </p>
                                <div className="text-[11px] font-medium text-slate-500 bg-slate-50 border border-slate-100 p-3 rounded-xl leading-relaxed whitespace-pre-line">
                                  <span className="font-bold text-slate-700 block mb-1">AI Explanation:</span>
                                  {q.rationale}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="quiz-empty"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                        className="w-full max-w-md bg-white border border-slate-100 rounded-3xl p-8 shadow-sm flex flex-col gap-6 text-center"
                      >
                        <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto border border-emerald-100">
                          <HelpCircle size={28} />
                        </div>
                        <div className="space-y-2">
                          <h2 className="text-xl font-bold text-slate-800">Exam Practice Quiz</h2>
                          <p className="text-xs text-slate-500 font-medium leading-relaxed max-w-sm mx-auto">
                            Generate multiple choice exam modules to test your recall on note facts dynamically.
                          </p>
                        </div>
                        <button
                          onClick={handleGenerateQuiz}
                          className="w-full h-14 bg-slate-900 hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                        >
                          <Sparkles size={18} /> Generate Practice Quiz
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}

              {/* TAB 4: GROUNDED AI TUTOR CHAT */}
              {activeTab === 'chat' && (
                <motion.div
                  key="chat-tab"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="h-full flex flex-col md:flex-row overflow-hidden"
                >
                  {/* Left: Chat scroller */}
                  <div className="flex-1 flex flex-col h-full bg-white relative">
                    
                    {/* Chat Messages */}
                    <div 
                      ref={chatScrollRef}
                      className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4"
                    >
                      {rawText.trim() && (
                        <motion.div
                          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1 }}
                          className="flex gap-3"
                        >
                          <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 mt-1 bg-indigo-50 border border-indigo-100 flex items-center justify-center font-bold text-xs text-indigo-600">
                            Tutor
                          </div>
                          <div className="flex flex-col items-start max-w-[90%] md:max-w-[80%]">
                            <div className="p-4 rounded-2xl shadow-sm bg-slate-50 text-slate-700 border border-slate-100 rounded-tl-none">
                              <StructuredAIResponse
                                compact
                                content={`### AI Study Tutor Ready\nI have fully ingested your study material and can explain concepts, walk through formulas, or quiz you strictly from these notes.\n\n### Quick Revision Ideas\n- *"What is the most important concept here?"*\n- *"Give me a practice example on this note content."*\n- *"Create a simple real-world analogy to explain this."*`}
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}
                      {chatMessages.map((msg) => {
                        const isMe = msg.role === 'user';
                        return (
                          <motion.div
                            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1 }}
                            key={msg.id}
                            className={`flex gap-3 ${isMe ? 'flex-row-reverse' : ''}`}
                          >
                            <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 mt-1 bg-indigo-50 border border-indigo-100 flex items-center justify-center font-bold text-xs text-indigo-600">
                              {isMe ? 'Me' : 'Tutor'}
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
                          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center font-bold text-xs text-indigo-600 shrink-0">
                            Tutor
                          </div>
                          <div className="p-4 rounded-2xl text-xs font-semibold leading-relaxed shadow-sm bg-slate-50 text-slate-500 border border-slate-100 rounded-tl-none flex items-center gap-1.5">
                            <Loader2 className="animate-spin text-indigo-600" size={14} />
                            Tutor is recalling facts...
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Quick Study Aids Tags */}
                    <div className="px-4 py-2 border-t border-[#E5E5DF] bg-[#FBFBF9] flex gap-2 overflow-x-auto whitespace-nowrap scrollbar-none shrink-0">
                      <button
                        onClick={() => triggerQuickPrompt("What are the most critical concepts here?")}
                        className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                      >
                        Focus Concepts
                      </button>
                      <button
                        onClick={() => triggerQuickPrompt("Give me a mock exam question on this note content")}
                        className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                      >
                        Practice Problem
                      </button>
                      <button
                        onClick={() => triggerQuickPrompt("Create a simple real-world analogy to explain this")}
                        className="px-3 py-1.5 bg-white hover:border-[#1D4ED8] hover:text-[#1D4ED8] text-[#575752] font-medium border border-[#E5E5DF] rounded-lg text-xs cursor-pointer transition-colors shrink-0"
                      >
                        Explanatory Analogy
                      </button>
                    </div>

                    {/* Input Bar */}
                    <form 
                      onSubmit={handleSendChatMessage}
                      className="p-4 border-t border-[#E2E8F0] flex gap-3 shrink-0"
                    >
                      <input
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Ask your study tutor anything grounded in this note..."
                        className="flex-1 px-4 h-12 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 transition-all font-semibold text-xs text-slate-700"
                      />
                      <button
                        id="chat-send-btn"
                        type="submit"
                        disabled={!chatInput.trim() || chatLoading}
                        className="w-12 h-12 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-all disabled:opacity-50 shadow-md shadow-indigo-100 cursor-pointer shrink-0"
                      >
                        <Send size={16} />
                      </button>
                    </form>
                  </div>

                  {/* Right Panel: Anchored grounding context */}
                  <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-[#E2E8F0] bg-slate-50 flex flex-col p-6 gap-6 h-40 md:h-full overflow-y-auto shrink-0">
                    <div>
                      <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Grounding Anchor</span>
                      <h4 className="font-bold text-slate-800 text-sm mt-0.5">Note Grounded Details</h4>
                    </div>

                    <div className="p-4 bg-white border border-slate-100 rounded-2xl shadow-sm space-y-2">
                      <div className="flex items-center gap-2 text-slate-700 font-bold text-xs">
                        <FileText size={16} className="text-slate-400" /> Syllabus Context
                      </div>
                      <p className="text-[10px] text-slate-400 font-medium leading-relaxed line-clamp-5">
                        {rawText}
                      </p>
                    </div>
                  </div>
                </motion.div>
              )}

            </AnimatePresence>
          )}
        </div>

      </main>
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <WorkspaceContent />
    </Suspense>
  );
}
