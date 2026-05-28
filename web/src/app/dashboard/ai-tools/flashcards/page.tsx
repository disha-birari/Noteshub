"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import Sidebar from '@/components/Sidebar';
import { 
  ArrowLeft, 
  Sparkles, 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle, 
  RotateCw, 
  PlusCircle, 
  Loader2, 
  Bookmark,
  Check,
  RefreshCw,
  FolderOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

function FlashcardsContent() {
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId');
  const queryTopic = searchParams.get('topic');
  const router = useRouter();

  const [loadingNote, setLoadingNote] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [rawText, setRawText] = useState('');
  const [flashcards, setFlashcards] = useState<{ front: string; back: string }[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Gamification & tracking state
  const [masteredIds, setMasteredIds] = useState<number[]>([]);
  const [reviewIds, setReviewIds] = useState<number[]>([]);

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

  const handleGenerateCards = async () => {
    if (!rawText.trim()) return;

    setGenerating(true);
    setFlashcards([]);
    setCurrentIndex(0);
    setIsFlipped(false);
    setMasteredIds([]);
    setReviewIds([]);

    try {
      const response = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'flashcards',
          text: rawText
        })
      });
      if (!response.ok) {
        throw new Error("Failed to generate flashcards via secure API route");
      }
      const data = await response.json();
      const cards = data.result;
      if (Array.isArray(cards)) {
        setFlashcards(cards);
      } else {
        throw new Error("Invalid format returned by AI.");
      }
    } catch (error) {
      console.error("Error generating flashcards:", error);
      alert("Failed to generate flashcards. Please check if your Gemini API key in .env.local is valid.");
    } finally {
      setGenerating(false);
    }
  };

  const handleNext = () => {
    if (currentIndex < flashcards.length - 1) {
      setIsFlipped(false);
      setTimeout(() => {
        setCurrentIndex(currentIndex + 1);
      }, 150);
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setIsFlipped(false);
      setTimeout(() => {
        setCurrentIndex(currentIndex - 1);
      }, 150);
    }
  };

  const markMastered = (idx: number) => {
    // Remove from review list if present
    setReviewIds(prev => prev.filter(i => i !== idx));
    if (!masteredIds.includes(idx)) {
      setMasteredIds(prev => [...prev, idx]);
    }
    handleNext();
  };

  const markReviewNeeded = (idx: number) => {
    // Remove from mastered list if present
    setMasteredIds(prev => prev.filter(i => i !== idx));
    if (!reviewIds.includes(idx)) {
      setReviewIds(prev => [...prev, idx]);
    }
    handleNext();
  };

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      {/* CSS 3D Flip Styles */}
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
          -webkit-backface-visibility: hidden; /* Safari */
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
            <div className="w-10 h-10 bg-violet-50 text-violet-600 rounded-xl flex items-center justify-center">
              <RotateCw size={20} className="animate-spin" style={{ animationDuration: '6s' }} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#1E293B]">AI 3D Flashcards</h1>
              <p className="text-xs text-[#64748B] font-medium">Tactile double-sided cards for active review</p>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-8 max-w-4xl mx-auto w-full">
          
          {loadingNote ? (
            <div className="flex flex-col items-center justify-center p-12 gap-3 text-center">
              <Loader2 className="animate-spin text-violet-600" size={36} />
              <p className="text-sm font-bold text-slate-500">Loading source notes...</p>
            </div>
          ) : flashcards.length > 0 ? (
            
            // Flashcard Workspace
            <div className="w-full max-w-xl flex flex-col gap-6">
              
              {/* Stats Bar */}
              <div className="flex justify-between items-center bg-white border border-slate-100 rounded-2xl px-6 py-4 shadow-sm">
                <span className="text-xs font-bold text-slate-400">SCOREBOARD</span>
                <div className="flex items-center gap-4 text-xs font-black">
                  <span className="px-3 py-1 bg-green-50 text-green-600 rounded-full flex items-center gap-1">
                    Mastered: {masteredIds.length}
                  </span>
                  <span className="px-3 py-1 bg-amber-50 text-amber-600 rounded-full flex items-center gap-1">
                    Review: {reviewIds.length}
                  </span>
                </div>
              </div>

              {/* 3D Flashcard */}
              <div 
                onClick={() => setIsFlipped(!isFlipped)}
                className="flip-container w-full aspect-[4/3] min-h-[300px] md:min-h-[350px] cursor-pointer"
              >
                <div className={`flip-card-inner border border-slate-100 shadow-xl ${isFlipped ? 'flipped' : ''}`}>
                  
                  {/* Front Side */}
                  <div className="flip-card-front bg-gradient-to-br from-[#1E293B] to-slate-900 text-white relative">
                    <span className="absolute top-6 left-6 text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Sparkles size={12} className="text-violet-400 animate-pulse" />
                      Question / Concept
                    </span>
                    <span className="absolute top-6 right-6 text-xs font-bold text-slate-500">
                      Card {currentIndex + 1} of {flashcards.length}
                    </span>
                    <h2 className="text-xl md:text-2xl font-black max-w-md text-center leading-relaxed px-4">
                      {flashcards[currentIndex].front}
                    </h2>
                    <span className="absolute bottom-6 text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                      <RefreshCw size={12} className="animate-spin" style={{ animationDuration: '4s' }} />
                      Click Card to Reveal Answer
                    </span>
                  </div>

                  {/* Back Side */}
                  <div className="flip-card-back bg-white text-slate-700 relative border border-slate-100">
                    <span className="absolute top-6 left-6 text-[10px] font-black text-indigo-500 uppercase tracking-widest flex items-center gap-1.5">
                      <CheckCircle size={12} />
                      AI Answer / Rationale
                    </span>
                    <span className="absolute top-6 right-6 text-xs font-bold text-slate-400">
                      Card {currentIndex + 1} of {flashcards.length}
                    </span>
                    <div className="max-w-md text-center overflow-y-auto max-h-[70%] font-semibold text-sm md:text-base text-slate-700 leading-relaxed px-4">
                      {flashcards[currentIndex].back}
                    </div>
                    <span className="absolute bottom-6 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      Click Card to Show Question
                    </span>
                  </div>

                </div>
              </div>

              {/* Navigation Controllers */}
              <div className="flex justify-between items-center gap-4">
                <button
                  onClick={handlePrev}
                  disabled={currentIndex === 0}
                  className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:shadow-md transition-all cursor-pointer"
                >
                  <ChevronLeft size={22} />
                </button>

                {/* Score Log Buttons */}
                <div className="flex-1 flex gap-3">
                  <button
                    onClick={() => markReviewNeeded(currentIndex)}
                    className="flex-1 h-12 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    Need Review 🔁
                  </button>
                  <button
                    onClick={() => markMastered(currentIndex)}
                    className="flex-1 h-12 border border-green-200 bg-green-50 hover:bg-green-100 text-green-700 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    Mastered ✅
                  </button>
                </div>

                <button
                  onClick={handleNext}
                  disabled={currentIndex === flashcards.length - 1}
                  className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed hover:shadow-md transition-all cursor-pointer"
                >
                  <ChevronRight size={22} />
                </button>
              </div>

              {/* Final Complete Banner */}
              {masteredIds.length + reviewIds.length === flashcards.length && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-4 bg-indigo-50 border border-indigo-100 text-indigo-700 rounded-2xl text-center text-xs font-bold leading-relaxed flex flex-col gap-2 shadow-sm"
                >
                  🎉 Amazing! You have reviewed all flashcards in this deck!
                  <button
                    onClick={handleGenerateCards}
                    className="mx-auto w-fit px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-[10px] uppercase font-black tracking-wider flex items-center gap-1 cursor-pointer"
                  >
                    Restart Review <RefreshCw size={10} />
                  </button>
                </motion.div>
              )}

            </div>
          ) : (
            
            // Setup & Empty state
            <div className="w-full max-w-xl bg-white border border-slate-100 rounded-3xl p-8 shadow-sm flex flex-col gap-6 text-center">
              <div className="w-16 h-16 bg-violet-50 text-violet-600 rounded-3xl flex items-center justify-center mx-auto shadow-sm">
                <Bookmark size={28} />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-[#1E293B]">AI Flashcard Deck Creator</h2>
                <p className="text-xs text-slate-500 font-medium leading-relaxed max-w-md mx-auto">
                  Transform raw notes into active recall flashcards. Review concepts, flip in 3D, and mark cards to track your academic mastery.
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
                onClick={handleGenerateCards}
                disabled={generating || !rawText.trim()}
                className="w-full h-14 bg-[#1E293B] hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="animate-spin" size={20} />
                    Creating Flashcards...
                  </>
                ) : (
                  <>
                    <Sparkles size={20} />
                    Generate Flashcards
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

export default function FlashcardsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <FlashcardsContent />
    </Suspense>
  );
}
