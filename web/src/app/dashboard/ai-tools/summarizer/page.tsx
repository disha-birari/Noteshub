"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { db } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import Sidebar from '@/components/Sidebar';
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
  BookOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

function SummarizerContent() {
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId');
  const queryTopic = searchParams.get('topic');
  const router = useRouter();

  const [loadingNote, setLoadingNote] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [rawText, setRawText] = useState('');
  const [summary, setSummary] = useState('');
  const [summaryStyle, setSummaryStyle] = useState<'comprehensive' | 'cheatsheet' | 'concepts'>('comprehensive');
  const [copied, setCopied] = useState(false);
  const [noteInfo, setNoteInfo] = useState<any>(null);
  const [mounted, setMounted] = useState(false);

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
            setNoteInfo(data);
            
            // Prefill study information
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
        setRawText(`Topic: ${queryTopic}\nDetailed academic overview and core concepts related to ${queryTopic}.`);
      }
    };

    loadSourceData();
  }, [noteId, queryTopic, mounted]);

  const handleGenerateSummary = async () => {
    if (!rawText.trim()) return;

    setGenerating(true);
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

      const response = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'summary',
          text: promptText
        })
      });
      if (!response.ok) {
        throw new Error("Failed to generate summary via secure API route");
      }
      const data = await response.json();
      setSummary(data.result);
    } catch (error) {
      console.error("Error generating summary:", error);
      setSummary("Failed to generate summary. Please check if your Gemini API key in .env.local is valid and configured.");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = () => {
    if (!summary) return;
    navigator.clipboard.writeText(summary);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
              <Sparkles size={20} className="animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#1E293B]">AI Note Summarizer</h1>
              <p className="text-xs text-[#64748B] font-medium">Condense long academic texts in seconds</p>
            </div>
          </div>
          
          {summary && (
            <button
              onClick={handleCopy}
              className="px-4 py-2 border border-[#E2E8F0] rounded-xl text-xs font-bold text-[#64748B] hover:text-[#1E293B] hover:bg-slate-50 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check size={14} className="text-green-500" /> : <Clipboard size={14} />}
              {copied ? 'Copied!' : 'Copy Summary'}
            </button>
          )}
        </header>

        {/* Content Pane Splitter */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          
          {/* Left Pane: Sources & Configuration */}
          <div className="w-full md:w-[40%] bg-white border-r border-[#E2E8F0] flex flex-col overflow-y-auto p-6 gap-6 shrink-0">
            <div>
              <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">Step 1</span>
              <h2 className="text-lg font-bold text-[#1E293B] mt-1">Review Study Text</h2>
              <p className="text-xs text-slate-500 font-medium">Add, edit, or paste your study content below.</p>
            </div>

            {loadingNote ? (
              <div className="flex justify-center py-10">
                <Loader2 className="animate-spin text-slate-300" size={32} />
              </div>
            ) : (
              <div className="flex flex-col gap-5 flex-1">
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Paste your study notes or type study concepts here..."
                  className="w-full flex-1 min-h-[250px] p-5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-indigo-500 transition-all font-medium text-sm text-slate-700 leading-relaxed resize-none"
                />

                <div className="space-y-3">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Summary Format</label>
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
                      <span className="text-[10px] font-bold">Standard</span>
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
                      <span className="text-[10px] font-bold">Cheatsheet</span>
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
                      <span className="text-[10px] font-bold">Concepts</span>
                    </button>

                  </div>
                </div>

                <button
                  onClick={handleGenerateSummary}
                  disabled={generating || !rawText.trim()}
                  className="w-full h-14 bg-[#1E293B] hover:bg-black text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {generating ? (
                    <>
                      <Loader2 className="animate-spin" size={20} />
                      Summarizing...
                    </>
                  ) : (
                    <>
                      <Sparkles size={20} />
                      Generate Summary
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Right Pane: AI Result Output */}
          <div className="flex-1 bg-slate-50/50 overflow-y-auto p-6 md:p-10 flex flex-col gap-6">
            <AnimatePresence mode="wait">
              {generating ? (
                <motion.div 
                  key="loading"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-4"
                >
                  <div className="w-16 h-16 bg-indigo-50 border border-indigo-100 rounded-3xl flex items-center justify-center text-indigo-600 animate-spin">
                    <Loader2 size={32} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#1E293B]">Generating AI Summary</h3>
                    <p className="text-xs text-slate-500 font-medium mt-1">Applying academic processing on your note details...</p>
                  </div>
                </motion.div>
              ) : summary ? (
                <motion.div
                  key="output"
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white border border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm flex flex-col gap-6"
                >
                  <div className="flex justify-between items-center border-b border-slate-50 pb-4">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                        <Award size={16} />
                      </div>
                      <span className="text-sm font-bold text-[#1E293B]">AI-Generated Results</span>
                    </div>
                    <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest px-2.5 py-1 bg-indigo-50 rounded-full">
                      {summaryStyle} summary
                    </span>
                  </div>

                  {/* Render Summary content */}
                  <div className="prose max-w-none text-slate-700 font-medium text-sm leading-relaxed space-y-4 whitespace-pre-line">
                    {summary}
                  </div>
                </motion.div>
              ) : (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex-1 flex flex-col items-center justify-center text-center p-8 max-w-md mx-auto gap-4"
                >
                  <div className="w-16 h-16 bg-slate-100 border border-slate-200 rounded-3xl flex items-center justify-center text-slate-300">
                    <FileText size={32} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#1E293B]">No Summary Yet</h3>
                    <p className="text-xs text-slate-500 font-medium mt-1">
                      Check your notes text on the left, select a style, and click "Generate Summary" to begin processing!
                    </p>
                  </div>
                  <button
                    onClick={handleGenerateSummary}
                    disabled={!rawText.trim()}
                    className="mt-2 px-6 h-12 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md shadow-indigo-100 disabled:opacity-50 cursor-pointer"
                  >
                    Start Generating <ChevronRight size={14} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

        </div>
      </main>
    </div>
  );
}

export default function SummarizerPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <SummarizerContent />
    </Suspense>
  );
}
