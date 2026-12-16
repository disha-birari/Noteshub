"use client";

import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Check,
  ChevronRight,
  Clipboard,
  Clock,
  FileEdit,
  FileText,
  HelpCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { generateAI } from '@/lib/aiClient';
import { isImageFile, isPdfFile } from '@/lib/noteUtils';
import { resolveNoteStudyText } from '@/lib/storage';
import { recordExternalQuizProgress, updateActivityStats } from '@/lib/curriculumData';
import { logQuizMistakes } from '@/lib/cheatSheet';
import { useAuth } from '@/hooks/useAuth';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { extractTextFromPDFWithOCR } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';

interface StudioNoteOption {
  id: string;
  title?: string;
  subject?: string;
  url?: string;
  fileName?: string;
  fileType?: string;
  description?: string;
}

interface QuizQuestion {
  question: string;
  choices: string[];
  correctIndex: number;
  rationale: string;
}

interface MockExamQuestion extends QuizQuestion {
  marks?: number;
  topic?: string;
}

interface PDFStudyStudioProps {
  notes: StudioNoteOption[];
  onOpenUploadWizard: () => void;
}

type StudioMode = 'quiz' | 'summarize' | 'mock-exam';

export default function PDFStudyStudio({ notes, onOpenUploadWizard }: PDFStudyStudioProps) {
  const { user } = useAuth();
  const [mode, setMode] = useState<StudioMode>('quiz');
  const [sourceType, setSourceType] = useState<'pdf' | 'library' | 'text'>('pdf');
  const [selectedNoteId, setSelectedNoteId] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [extracting, setExtracting] = useState(false);
  const [extractedText, setExtractedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statsSynced, setStatsSynced] = useState(false);
  const examStatsRecordedRef = useRef(false);

  // Quiz state
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizIdx, setQuizIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checkedAnswer, setCheckedAnswer] = useState(false);
  const quizMistakesRef = useRef<
    { question: string; chosenAnswer: string; correctAnswer: string; rationale?: string; source: 'quiz' }[]
  >([]);
  const [quizScore, setQuizScore] = useState(0);
  const [quizDone, setQuizDone] = useState(false);

  // Summary state
  const [summaryOutput, setSummaryOutput] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Mock Exam state
  const [examQuestions, setExamQuestions] = useState<MockExamQuestion[]>([]);
  const [examAnswers, setExamAnswers] = useState<Record<number, number>>({});
  const [examSubmitted, setExamSubmitted] = useState(false);
  const [examSecondsLeft, setExamSecondsLeft] = useState(15 * 60);
  const [examRunning, setExamRunning] = useState(false);

  useEffect(() => {
    if (!examRunning || examSubmitted) return;
    const timer = setInterval(() => {
      setExamSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setExamSubmitted(true);
          setExamRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [examRunning, examSubmitted]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setError('');
    setUploadedFileName(file.name);
    setExtracting(true);

    try {
      let text = '';
      if (isPdfFile(file)) {
        text = await extractTextFromPDFWithOCR(file);
      } else if (isImageFile(file)) {
        text = await extractTextFromImage(file);
      } else {
        throw new Error('Please upload a PDF or image file (.pdf, .png, .jpg).');
      }

      if (!text.trim()) {
        throw new Error('Could not extract readable text from this file. Try another PDF or paste text.');
      }
      setExtractedText(text);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to extract text from file.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSelectLibraryNote = async (noteId: string) => {
    setSelectedNoteId(noteId);
    const note = notes.find((n) => n.id === noteId);
    if (!note) return;

    setExtracting(true);
    setError('');
    try {
      const fullText = await resolveNoteStudyText(note);
      const content = [
        `Title: ${note.title || ''}`,
        `Subject: ${note.subject || ''}`,
        fullText,
      ]
        .filter(Boolean)
        .join('\n');
      setExtractedText(content);
    } finally {
      setExtracting(false);
    }
  };

  const resetOutputs = () => {
    setError('');
    setStatsSynced(false);
    examStatsRecordedRef.current = false;
    setQuizQuestions([]);
    setQuizIdx(0);
    setSelectedChoice(null);
    setCheckedAnswer(false);
    setQuizScore(0);
    setQuizDone(false);
    quizMistakesRef.current = [];
    setSummaryOutput('');
    setExamQuestions([]);
    setExamAnswers({});
    setExamSubmitted(false);
    setExamRunning(false);
    setExamSecondsLeft(15 * 60);
  };

  const handleRunMode = async () => {
    if (!extractedText.trim()) {
      setError('Please upload a PDF/image, choose a library note, or paste your notes first.');
      return;
    }

    resetOutputs();
    setLoading(true);

    try {
      if (mode === 'quiz') {
        const res = await generateAI({ type: 'quiz', text: extractedText });
        if (!Array.isArray(res) || res.length === 0) {
          throw new Error('Could not generate quiz questions from the provided notes.');
        }
        setQuizQuestions(res as QuizQuestion[]);
      } else if (mode === 'summarize') {
        const res = await generateAI({ type: 'summary', text: extractedText });
        setSummaryOutput(String(res));
        if (user) {
          void updateActivityStats(user.uid, 'notes').then(() => setStatsSynced(true));
        }
      } else {
        const res = await generateAI({ type: 'mock-exam', text: extractedText });
        if (!Array.isArray(res) || res.length === 0) {
          throw new Error('Could not generate mock exam questions from the extracted PDF.');
        }
        setExamQuestions(res as MockExamQuestion[]);
        setExamSecondsLeft(res.length * 90);
        setExamRunning(true);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'AI generation failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const formatClock = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const examScoreStats = examQuestions.reduce(
    (acc, q, idx) => {
      const marks = q.marks || 2;
      acc.totalMarks += marks;
      if (examAnswers[idx] === q.correctIndex) {
        acc.earnedMarks += marks;
        acc.correctCount += 1;
      }
      return acc;
    },
    { totalMarks: 0, earnedMarks: 0, correctCount: 0 }
  );

  useEffect(() => {
    if (!examSubmitted || examQuestions.length === 0 || examStatsRecordedRef.current || !user) return;
    examStatsRecordedRef.current = true;
    const selectedNote = notes.find((n) => n.id === selectedNoteId);
    void recordExternalQuizProgress(
      user.uid,
      examScoreStats.correctCount,
      examQuestions.length,
      selectedNote?.subject
    ).then(() => setStatsSynced(true));

    const missedMock = examQuestions
      .map((q, idx) => {
        const chosenIdx = examAnswers[idx];
        if (chosenIdx === q.correctIndex) return null;
        return {
          topic: q.topic || selectedNote?.subject || 'Mock Exam',
          question: q.question,
          chosenAnswer:
            typeof chosenIdx === 'number' && q.choices[chosenIdx]
              ? q.choices[chosenIdx]
              : 'Unanswered',
          correctAnswer: q.choices[q.correctIndex] || '',
          rationale: q.rationale,
          source: 'mock-exam' as const,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (missedMock.length > 0) {
      void logQuizMistakes(user.uid, selectedNote?.subject || 'General', missedMock);
    }
  }, [
    examSubmitted,
    examQuestions,
    examAnswers,
    user,
    notes,
    selectedNoteId,
    examScoreStats.correctCount,
  ]);

  return (
    <section className="bg-white rounded-xl border border-[#E5E5DF] p-6 space-y-5">
      {/* Header + Upload Wizard Trigger */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5DF] pb-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#1D4ED8] block">
            PDF &amp; Notes Studio
          </span>
          <h2 className="text-lg font-bold text-[#141413] mt-0.5">
            Quiz, Summarize &amp; Mock Exam from Notes
          </h2>
          <p className="text-xs text-[#575752] mt-0.5">
            Upload a PDF or pick a library note to generate quizzes, structured summaries, or timed mock exams.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenUploadWizard}
          className="h-9 px-3.5 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Upload size={14} />
          Add Notes
        </button>
      </div>

      {/* 3-Option Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => {
            setMode('quiz');
            setError('');
          }}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-3 ${
            mode === 'quiz'
              ? 'border-[#15803D] bg-[#ECFDF5]/60'
              : 'border-[#E5E5DF] bg-[#FBFBF9] hover:border-[#D6D6CE]'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0">
            <HelpCircle size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#141413]">01. Quiz</p>
            <p className="text-xs text-[#575752]">Practice generated MCQs</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('summarize');
            setError('');
          }}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-3 ${
            mode === 'summarize'
              ? 'border-[#1D4ED8] bg-[#EEF2FF]/60'
              : 'border-[#E5E5DF] bg-[#FBFBF9] hover:border-[#D6D6CE]'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <FileEdit size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#141413]">02. Summarize</p>
            <p className="text-xs text-[#575752]">Structured revision notes</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('mock-exam');
            setError('');
          }}
          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-3 ${
            mode === 'mock-exam'
              ? 'border-[#141413] bg-[#F1F1EC]'
              : 'border-[#E5E5DF] bg-[#FBFBF9] hover:border-[#D6D6CE]'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-white border border-[#E5E5DF] text-[#141413] flex items-center justify-center shrink-0">
            <Timer size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#141413]">03. Mock Exam</p>
            <p className="text-xs text-[#575752]">Timed test from PDF</p>
          </div>
        </button>
      </div>

      {/* Note Source Selector + Input */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-4 bg-slate-50/70 p-5 rounded-2xl border border-slate-100">
          <div className="flex gap-1.5 p-1 bg-white border border-slate-200 rounded-xl">
            {(
              [
                { id: 'pdf', label: 'Upload PDF / Img' },
                { id: 'library', label: 'Library Note' },
                { id: 'text', label: 'Paste Text' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setSourceType(src.id)}
                className={`flex-1 py-2 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                  sourceType === src.id
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          {sourceType === 'pdf' && (
            <div className="relative border-2 border-dashed border-slate-300 hover:border-indigo-400 rounded-2xl p-6 bg-white flex flex-col items-center justify-center gap-2 text-center cursor-pointer">
              <input
                type="file"
                accept=".pdf,image/*"
                onChange={(e) => void handleFileUpload(e)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              {extracting ? (
                <>
                  <Loader2 size={24} className="animate-spin text-indigo-600" />
                  <p className="text-xs font-bold text-indigo-600">Extracting text from PDF...</p>
                </>
              ) : (
                <>
                  <Upload size={22} className="text-slate-500" />
                  <p className="text-xs font-bold text-slate-700">
                    {uploadedFileName || 'Drop PDF or Image notes here'}
                  </p>
                  <p className="text-[10px] font-semibold text-slate-400">
                    Extracts questions &amp; notes locally in your browser
                  </p>
                </>
              )}
            </div>
          )}

          {sourceType === 'library' && (
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                Choose Published Note
              </label>
              <select
                value={selectedNoteId}
                onChange={(e) => void handleSelectLibraryNote(e.target.value)}
                disabled={extracting}
                className="w-full px-3.5 py-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                <option value="">-- Select a note from library --</option>
                {notes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({n.subject || 'General'})
                  </option>
                ))}
              </select>
              {extracting && (
                <p className="text-[11px] font-semibold text-indigo-600 flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin" /> Fetching note &amp; extracting text (OCR if scanned)...
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
              Extracted / Notes Content ({extractedText.length} chars)
            </label>
            <textarea
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder="Upload a PDF above or paste your notes/questions here..."
              className="w-full h-40 p-3.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 resize-none"
            />
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-600">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading || extracting || !extractedText.trim()}
            onClick={() => void handleRunMode()}
            className="w-full h-12 bg-[#1E293B] hover:bg-black text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {mode === 'quiz'
                  ? 'Creating Quiz Questions...'
                  : mode === 'summarize'
                  ? 'Summarizing Notes...'
                  : 'Building Mock Exam from PDF...'}
              </>
            ) : (
              <>
                <Sparkles size={16} />
                {mode === 'quiz'
                  ? 'Generate Quiz from Notes'
                  : mode === 'summarize'
                  ? 'Summarize Notes'
                  : 'Start Mock Exam from PDF'}
              </>
            )}
          </button>
        </div>

        {/* Right Output Panel */}
        <div className="lg:col-span-7 bg-slate-50/50 border border-slate-100 rounded-2xl p-6 min-h-[360px] flex flex-col">
          {/* QUIZ OUTPUT */}
          {mode === 'quiz' && (
            <>
              {quizQuestions.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-slate-400">
                  <HelpCircle size={32} className="text-emerald-400" />
                  <p className="text-sm font-bold text-slate-700">Quiz Mode Ready</p>
                  <p className="text-xs max-w-sm">
                    Add your notes on the left and click &quot;Generate Quiz from Notes&quot; to practice interactive MCQs.
                  </p>
                </div>
              ) : quizDone ? (
                <div className="space-y-4">
                  <div className="bg-white p-6 rounded-2xl border border-slate-100 text-center space-y-2">
                    <Award size={32} className="mx-auto text-emerald-600" />
                    <h3 className="text-xl font-black text-slate-900">
                      Quiz Score: {quizScore} / {quizQuestions.length}
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold">
                      Accuracy: {Math.round((quizScore / quizQuestions.length) * 100)}%
                      {statsSynced ? ' · Saved to Dashboard Stats' : ''}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleRunMode()}
                      className="mt-2 px-4 py-2 bg-[#1E293B] text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw size={13} /> New Quiz
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-between items-center text-[11px] font-black text-slate-500 uppercase">
                    <span>
                      Question {quizIdx + 1} of {quizQuestions.length}
                    </span>
                    <span>Score: {quizScore}</span>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                    <h3 className="text-sm font-bold text-slate-900">{quizQuestions[quizIdx].question}</h3>
                    <div className="space-y-2">
                      {quizQuestions[quizIdx].choices.map((choice, idx) => {
                        const isSelected = selectedChoice === idx;
                        const isCorrect = idx === quizQuestions[quizIdx].correctIndex;
                        let style = 'border-slate-200 bg-white hover:bg-slate-50';
                        if (checkedAnswer) {
                          if (isCorrect) style = 'border-emerald-400 bg-emerald-50 text-emerald-800';
                          else if (isSelected) style = 'border-rose-400 bg-rose-50 text-rose-800';
                        } else if (isSelected) {
                          style = 'border-indigo-500 bg-indigo-50 text-indigo-800';
                        }

                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={checkedAnswer}
                            onClick={() => setSelectedChoice(idx)}
                            className={`w-full p-3.5 rounded-xl border-2 text-left text-xs font-bold flex items-center justify-between cursor-pointer ${style}`}
                          >
                            <span>{choice}</span>
                            {checkedAnswer && isCorrect && <Check size={14} />}
                            {checkedAnswer && isSelected && !isCorrect && <X size={14} />}
                          </button>
                        );
                      })}
                    </div>

                    {checkedAnswer && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 font-medium">
                        <strong className="text-slate-800">Explanation:</strong> {quizQuestions[quizIdx].rationale}
                      </div>
                    )}

                    <div className="flex justify-end">
                      {!checkedAnswer ? (
                        <button
                          type="button"
                          disabled={selectedChoice === null}
                          onClick={() => {
                            const currentQ = quizQuestions[quizIdx];
                            if (selectedChoice === currentQ.correctIndex) {
                              setQuizScore((s) => s + 1);
                            } else if (selectedChoice !== null) {
                              quizMistakesRef.current.push({
                                question: currentQ.question,
                                chosenAnswer: currentQ.choices[selectedChoice] || 'Unknown',
                                correctAnswer: currentQ.choices[currentQ.correctIndex] || '',
                                rationale: currentQ.rationale,
                                source: 'quiz',
                              });
                            }
                            setCheckedAnswer(true);
                          }}
                          className="px-4 py-2.5 bg-[#1E293B] text-white rounded-xl text-xs font-bold disabled:opacity-40 cursor-pointer"
                        >
                          Check Answer
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (quizIdx < quizQuestions.length - 1) {
                              setQuizIdx((i) => i + 1);
                              setSelectedChoice(null);
                              setCheckedAnswer(false);
                            } else {
                              setQuizDone(true);
                              if (user) {
                                const selectedNote = notes.find((n) => n.id === selectedNoteId);
                                void recordExternalQuizProgress(
                                  user.uid,
                                  quizScore,
                                  quizQuestions.length,
                                  selectedNote?.subject
                                ).then(() => setStatsSynced(true));
                                if (quizMistakesRef.current.length > 0) {
                                  void logQuizMistakes(
                                    user.uid,
                                    selectedNote?.subject || 'General',
                                    quizMistakesRef.current
                                  );
                                }
                              }
                            }
                          }}
                          className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {quizIdx < quizQuestions.length - 1 ? 'Next Question' : 'Finish Quiz'}
                          <ChevronRight size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* SUMMARIZE OUTPUT */}
          {mode === 'summarize' && (
            <>
              {!summaryOutput ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-slate-400">
                  <FileText size={32} className="text-indigo-400" />
                  <p className="text-sm font-bold text-slate-700">Summarize Mode Ready</p>
                  <p className="text-xs max-w-sm">
                    Add your notes or upload a PDF on the left to get clean, structured bulleted notes.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-black text-indigo-600 uppercase tracking-wider">
                      Summarized Notes
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(summaryOutput);
                        setCopiedSummary(true);
                        setTimeout(() => setCopiedSummary(false), 1500);
                      }}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedSummary ? <Check size={12} className="text-emerald-600" /> : <Clipboard size={12} />}
                      {copiedSummary ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 max-h-[460px] overflow-y-auto">
                    <StructuredAIResponse content={summaryOutput} compact />
                  </div>
                </div>
              )}
            </>
          )}

          {/* MOCK EXAM OUTPUT */}
          {mode === 'mock-exam' && (
            <>
              {examQuestions.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-slate-400">
                  <Timer size={32} className="text-violet-400" />
                  <p className="text-sm font-bold text-slate-700">Mock Exam Mode Ready</p>
                  <p className="text-xs max-w-sm">
                    Upload your question bank or notes PDF on the left and start a timed mock exam on the extracted questions.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Exam Header Bar */}
                  <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-black text-violet-600 uppercase tracking-wider block">
                        Extracted PDF Mock Exam
                      </span>
                      <p className="text-xs font-bold text-slate-800">
                        Answered {Object.keys(examAnswers).length} / {examQuestions.length} Questions
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="px-3 py-1.5 bg-slate-100 rounded-xl text-xs font-black text-slate-800 inline-flex items-center gap-1.5">
                        <Clock size={13} className="text-violet-600" />
                        {formatClock(examSecondsLeft)}
                      </span>
                      {!examSubmitted && (
                        <button
                          type="button"
                          onClick={() => {
                            setExamSubmitted(true);
                            setExamRunning(false);
                          }}
                          className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                          Submit Mock Exam
                        </button>
                      )}
                    </div>
                  </div>

                  {examSubmitted && (
                    <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-black text-emerald-900">
                          Mock Exam Score: {examScoreStats.earnedMarks} / {examScoreStats.totalMarks} Marks (
                          {examScoreStats.correctCount}/{examQuestions.length} Correct)
                        </p>
                        <p className="text-xs font-semibold text-emerald-700">
                          Percentage:{' '}
                          {examScoreStats.totalMarks > 0
                            ? Math.round((examScoreStats.earnedMarks / examScoreStats.totalMarks) * 100)
                            : 0}
                          %{statsSynced ? ' · Saved to Dashboard Stats' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRunMode()}
                        className="px-3.5 py-2 bg-white border border-emerald-300 text-emerald-800 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Retake Mock Exam
                      </button>
                    </div>
                  )}

                  <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                    {examQuestions.map((q, qIdx) => {
                      const chosen = examAnswers[qIdx];
                      return (
                        <div key={qIdx} className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-black text-slate-400 uppercase">
                              Q{qIdx + 1} · {q.topic || 'Core Concept'}
                            </span>
                            <span className="px-2 py-0.5 bg-violet-50 text-violet-700 rounded text-[10px] font-black">
                              {q.marks || 2} Marks
                            </span>
                          </div>
                          <p className="text-xs font-bold text-slate-900">{q.question}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.choices.map((opt, oIdx) => {
                              const isPicked = chosen === oIdx;
                              const isRight = q.correctIndex === oIdx;
                              let cls = 'border-slate-200 bg-slate-50/50 text-slate-700';
                              if (examSubmitted) {
                                if (isRight) cls = 'border-emerald-400 bg-emerald-50 text-emerald-800';
                                else if (isPicked) cls = 'border-rose-400 bg-rose-50 text-rose-800';
                              } else if (isPicked) {
                                cls = 'border-violet-500 bg-violet-50 text-violet-800';
                              }
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  disabled={examSubmitted}
                                  onClick={() =>
                                    setExamAnswers((prev) => ({
                                      ...prev,
                                      [qIdx]: oIdx,
                                    }))
                                  }
                                  className={`p-2.5 rounded-xl border text-left text-[11px] font-semibold cursor-pointer ${cls}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {examSubmitted && (
                            <p className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                              <strong>Solution:</strong> {q.rationale}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
