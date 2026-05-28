"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { db } from '@/lib/firebase';
import { useAuth } from '@/hooks/useAuth';
import { updateUnitProgress, getCachedUserProfile } from '@/lib/curriculumData';
import { doc, getDoc } from 'firebase/firestore';
import Sidebar from '@/components/Sidebar';
import { 
  ArrowLeft, 
  Sparkles, 
  HelpCircle, 
  ChevronRight, 
  Award, 
  Check, 
  X, 
  RefreshCw, 
  Loader2, 
  Bookmark,
  Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface Question {
  question: string;
  choices: string[];
  correctIndex: number;
  rationale: string;
}

function QuizContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId');
  const queryTopic = searchParams.get('topic');
  const subjectId = searchParams.get('subjectId');
  const unitId = searchParams.get('unitId');
  const router = useRouter();

  const [loadingNote, setLoadingNote] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [rawText, setRawText] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [score, setScore] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Keep logs of answers for scorecard summary
  const [userAnswers, setUserAnswers] = useState<number[]>([]);

  useEffect(() => {
    setMounted(true);
  }, []);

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
            const initialText = `Subject: ${data.subject || ''}
Title: ${data.title || ''}
Branch: ${data.branch || ''}
Semester: ${data.semester || ''}
Description: ${data.description || 'Syllabus and study notes on ' + data.title + '.'}`;
            
            setRawText(initialText);
          }
        } catch (error) {
          console.error("Error loading note:", error);
        } finally {
          setLoadingNote(false);
        }
      } else if (queryTopic) {
        setRawText(`Topic: ${queryTopic}\nCore conceptual study content for academic focus on ${queryTopic}.`);
      }
    };

    loadSourceData();
  }, [noteId, queryTopic, mounted]);

  const handleGenerateQuiz = async () => {
    if (!rawText.trim()) return;

    setGenerating(true);
    setQuestions([]);
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setIsAnswered(false);
    setScore(0);
    setQuizFinished(false);
    setUserAnswers([]);

    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'quiz', text: rawText })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      const generatedQuestions = data.result;
      if (Array.isArray(generatedQuestions)) {
        setQuestions(generatedQuestions);
      } else {
        throw new Error("Invalid format returned by AI.");
      }
    } catch (error: any) {
      console.error("Error generating quiz:", error);
      alert(error.message || "Failed to generate quiz questions. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectAnswer = (idx: number) => {
    if (isAnswered) return;
    setSelectedAnswer(idx);
  };

  const handleSubmitAnswer = () => {
    if (selectedAnswer === null || isAnswered) return;

    const currentQuestion = questions[currentIndex];
    const correct = selectedAnswer === currentQuestion.correctIndex;
    
    if (correct) {
      setScore(prev => prev + 1);
    }
    
    setUserAnswers(prev => [...prev, selectedAnswer]);
    setIsAnswered(true);
  };

  const handleNextQuestion = () => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setSelectedAnswer(null);
      setIsAnswered(false);
    } else {
      setQuizFinished(true);
      if (user && subjectId && unitId) {
        const { branch, semester } = getCachedUserProfile(user.uid);
        updateUnitProgress(user.uid, branch, semester, subjectId, unitId, 'quiz', score);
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

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 flex flex-col h-screen overflow-hidden">
        {/* Header */}
        <header className="p-4 lg:p-6 bg-white border-b border-[#E2E8F0] flex justify-between items-center shrink-0 shadow-sm z-10">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => router.push('/dashboard/ai-tools')}
              className="p-2 hover:bg-slate-50 rounded-xl transition-colors text-slate-400 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center">
              <HelpCircle size={20} className="animate-bounce" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#1E293B]">Exam Practice Quiz</h1>
              <p className="text-xs text-[#64748B] font-medium">Verify your understanding with instant feedback</p>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-8 max-w-4xl mx-auto w-full">
          
          {loadingNote ? (
            <div className="flex flex-col items-center justify-center p-12 gap-3 text-center">
              <Loader2 className="animate-spin text-emerald-600" size={36} />
              <p className="text-sm font-bold text-slate-500">Loading source notes...</p>
            </div>
          ) : questions.length > 0 && !quizFinished ? (
            
            // Active Quiz Interface
            <div className="w-full max-w-xl flex flex-col gap-6">
              
              {/* Progress and Score Bar */}
              <div className="flex justify-between items-center bg-white border border-slate-100 rounded-2xl px-6 py-4 shadow-sm">
                <span className="text-xs font-bold text-slate-400">
                  QUESTION {currentIndex + 1} OF {questions.length}
                </span>
                <span className="text-xs font-bold text-slate-500">
                  Correct answers: {score}/{currentIndex + (isAnswered ? 1 : 0)}
                </span>
              </div>

              {/* Quiz Card */}
              <div className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-md flex flex-col gap-6">
                
                {/* Question */}
                <div className="flex gap-3">
                  <div className="w-8 h-8 bg-indigo-50 text-indigo-600 font-bold text-sm rounded-lg flex items-center justify-center shrink-0">
                    Q{currentIndex + 1}
                  </div>
                  <h2 className="text-lg font-black text-slate-900 leading-snug">
                    {questions[currentIndex].question}
                  </h2>
                </div>

                {/* Choices */}
                <div className="flex flex-col gap-3">
                  {questions[currentIndex].choices.map((choice, idx) => {
                    const isSelected = selectedAnswer === idx;
                    const isCorrect = idx === questions[currentIndex].correctIndex;
                    
                    let cardClass = 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50';
                    let icon = null;

                    if (isAnswered) {
                      if (isCorrect) {
                        cardClass = 'border-green-300 bg-green-50/50 text-green-700 font-bold';
                        icon = <Check size={16} className="text-green-600" />;
                      } else if (isSelected) {
                        cardClass = 'border-red-300 bg-red-50/50 text-red-700 font-bold';
                        icon = <X size={16} className="text-red-600" />;
                      } else {
                        cardClass = 'border-slate-100 bg-slate-50/50 opacity-60';
                      }
                    } else if (isSelected) {
                      cardClass = 'border-indigo-500 bg-indigo-50/50 text-indigo-700 ring-2 ring-indigo-500/20';
                    }

                    return (
                      <button
                        key={idx}
                        disabled={isAnswered}
                        onClick={() => handleSelectAnswer(idx)}
                        className={`w-full p-4.5 rounded-2xl border-2 text-left text-sm font-semibold transition-all flex items-center justify-between cursor-pointer ${cardClass}`}
                      >
                        <span className="flex-1 pr-4">{choice}</span>
                        {icon}
                      </button>
                    );
                  })}
                </div>

                {/* Rationale Subpanel */}
                <AnimatePresence>
                  {isAnswered && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex gap-3 text-xs leading-relaxed font-semibold text-slate-600"
                    >
                      <Info size={18} className="text-indigo-500 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-slate-800 uppercase block mb-1">Concept Rationale</span>
                        {questions[currentIndex].rationale}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Controllers */}
                <div className="pt-4 border-t border-slate-50 flex justify-end">
                  {!isAnswered ? (
                    <button
                      onClick={handleSubmitAnswer}
                      disabled={selectedAnswer === null}
                      className="h-12 px-6 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                    >
                      Check Answer <ChevronRight size={14} />
                    </button>
                  ) : (
                    <button
                      onClick={handleNextQuestion}
                      className="h-12 px-6 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md transition-all cursor-pointer animate-pulse"
                    >
                      {currentIndex < questions.length - 1 ? 'Next Question' : 'Finish Quiz'} <ChevronRight size={14} />
                    </button>
                  )}
                </div>

              </div>

            </div>
          ) : quizFinished ? (
            
            // Scorecard Summary Page
            <div className="w-full max-w-xl flex flex-col gap-6">
              
              {/* Scorecard */}
              <div className="bg-white border border-slate-100 rounded-3xl p-8 shadow-xl text-center flex flex-col items-center gap-6">
                <div className="w-20 h-20 bg-indigo-50 text-indigo-600 rounded-3xl flex items-center justify-center shadow-inner">
                  <Award size={40} />
                </div>

                <div className="space-y-2">
                  <h2 className="text-3xl font-black text-[#1E293B]">
                    {getQuizGrade(score, questions.length).label}
                  </h2>
                  <p className="text-sm font-semibold text-slate-500">
                    {getQuizGrade(score, questions.length).sub}
                  </p>
                </div>

                <div className="w-full py-6 bg-slate-50 rounded-2xl border border-slate-100 grid grid-cols-2 gap-4">
                  <div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Percentage Score</span>
                    <span className="text-3xl font-black text-[#1E293B] mt-1 block">{(score / questions.length) * 100}%</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Correct Questions</span>
                    <span className="text-3xl font-black text-emerald-600 mt-1 block">{score} / {questions.length}</span>
                  </div>
                </div>

                <button
                  onClick={handleGenerateQuiz}
                  className="w-full h-14 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-indigo-100 transition-all cursor-pointer"
                >
                  <RefreshCw size={18} />
                  Retake Quiz
                </button>
              </div>

              {/* Rationale Review Checklist */}
              <h2 className="text-lg font-bold text-slate-900 mt-4">Review Explanations</h2>
              <div className="flex flex-col gap-4">
                {questions.map((q, idx) => {
                  const uAns = userAnswers[idx];
                  const isCorrect = uAns === q.correctIndex;

                  return (
                    <div key={idx} className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex flex-col gap-3 text-left">
                      <div className="flex justify-between items-center border-b border-slate-50 pb-2">
                        <span className="text-xs font-bold text-slate-400">QUESTION {idx + 1}</span>
                        <span className={`px-2.5 py-0.5 text-[10px] font-black uppercase rounded-full ${isCorrect ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>
                          {isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>
                      <h4 className="font-bold text-sm text-[#1E293B] leading-snug">{q.question}</h4>
                      <div className="text-xs font-semibold text-slate-500">
                        <span className="font-bold text-slate-700">Correct Choice: </span>
                        {q.choices[q.correctIndex]}
                      </div>
                      <div className="text-xs font-medium text-slate-500 p-3 bg-slate-50 rounded-xl leading-relaxed">
                        <span className="font-bold text-slate-700 block mb-1">AI Explanation:</span>
                        {q.rationale}
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>
          ) : (
            
            // Empty / Pre-Generation setup
            <div className="w-full max-w-xl bg-white border border-slate-100 rounded-3xl p-8 shadow-sm flex flex-col gap-6 text-center">
              <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto shadow-sm">
                <HelpCircle size={28} />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-[#1E293B]">Exam Practice Quiz Engine</h2>
                <p className="text-xs text-slate-500 font-medium leading-relaxed max-w-md mx-auto">
                  Verify your comprehension with automated multiple choice tests. Instant grading, rationale review sheets, and scorecards are ready for review.
                </p>
              </div>
              
              <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl flex flex-col gap-3 text-left">
                <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Source Study Details</span>
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Study notes or topic contents..."
                  className="w-full h-32 p-3 bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-medium text-xs text-slate-600 resize-none leading-relaxed"
                />
              </div>

              <button
                onClick={handleGenerateQuiz}
                disabled={generating || !rawText.trim()}
                className="w-full h-14 bg-[#1E293B] hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="animate-spin" size={20} />
                    Creating MCQ Test...
                  </>
                ) : (
                  <>
                    <Sparkles size={20} />
                    Generate Practice Quiz
                  </>
                )}
              </button>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}

export default function QuizPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <CircleQuizContent />
    </Suspense>
  );
}

// Fixed Suspense wrapper name
const CircleQuizContent = QuizContent;
