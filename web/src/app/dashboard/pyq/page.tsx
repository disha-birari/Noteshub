"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { generateAI } from '@/lib/aiClient';
import { extractTextFromPDFWithOCR } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import {
  getCurriculumProgress,
  resolveUserProfile,
  Subject,
} from '@/lib/curriculumData';
import {
  computePYQAggregation,
  ExtractedPYQQuestion,
  listPYQAnalyses,
  normalizeQuestionType,
  PYQAnalysisRecord,
  PYQQuestionType,
  savePYQAnalysis,
} from '@/lib/pyqPredictor';
import { toast } from 'sonner';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  CalendarRange,
  FileText,
  Flame,
  Loader2,
  Plus,
  Sparkles,
  Target,
  Trash2,
  UploadCloud,
  AlertTriangle,
} from 'lucide-react';

interface RawAIQuestion {
  questionNumber?: string;
  questionText?: string;
  marks?: number | string;
  unit?: string;
  topic?: string;
  questionType?: string;
  isOptionalGroup?: string;
}

export default function PYQPredictorPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();

  const [branch, setBranch] = useState('cse');
  const [semester, setSemester] = useState('1');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectName, setSubjectName] = useState('');
  const [syllabusUnitsText, setSyllabusUnitsText] = useState('');

  const [files, setFiles] = useState<File[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [lowOcrFiles, setLowOcrFiles] = useState<string[]>([]);

  const [paperNames, setPaperNames] = useState<string[]>([]);
  const [questions, setQuestions] = useState<ExtractedPYQQuestion[]>([]);
  const [savedAnalyses, setSavedAnalyses] = useState<PYQAnalysisRecord[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;
    let active = true;
    const init = async () => {
      try {
        const profile = await resolveUserProfile(user.uid);
        if (!active) return;
        setBranch(profile.branch);
        setSemester(profile.semester);
        const subs = getCurriculumProgress(user.uid, profile.branch, profile.semester);
        setSubjects(subs);
        if (subs.length > 0 && !subjectName) {
          setSubjectName(subs[0].name);
          setSyllabusUnitsText(subs[0].units.map((u) => u.name).join('\n'));
        }
        const existing = await listPYQAnalyses(user.uid);
        if (active) setSavedAnalyses(existing);
      } catch (err) {
        console.error('Failed to load PYQ Predictor context:', err);
      }
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, mounted]);

  const handleSelectCurriculumSubject = (name: string) => {
    setSubjectName(name);
    const matched = subjects.find((s) => s.name === name);
    if (matched) {
      setSyllabusUnitsText(matched.units.map((u) => u.name).join('\n'));
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length === 0) return;
    setFiles((prev) => [...prev, ...picked].slice(0, 6));
    e.target.value = '';
  };

  const handleAnalyzePapers = async () => {
    if (!user) return;
    if (!subjectName.trim()) {
      toast.error('Please enter or select a subject name.');
      return;
    }
    if (files.length === 0) {
      toast.error('Upload at least 1 past question paper (2–3 recommended).');
      return;
    }

    setAnalyzing(true);
    setLowOcrFiles([]);
    const extractedAll: ExtractedPYQQuestion[] = [];
    const processedPapers: string[] = [];
    const lowConfidence: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgressLabel(`Extracting text (${i + 1}/${files.length}): ${file.name}`);
        let rawText = '';
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          rawText = await extractTextFromPDFWithOCR(file, 4);
        } else if (file.type.startsWith('image/')) {
          rawText = await extractTextFromImage(file);
        } else {
          rawText = await file.text();
        }

        const cleaned = rawText.replace(/---\s*Page\s*\d+[^-]*---/gi, '').trim();
        if (cleaned.length < 80) {
          lowConfidence.push(file.name);
        }
        if (cleaned.length < 20) {
          toast.error(`Could not extract readable text from ${file.name}.`);
          continue;
        }

        setProgressLabel(`Analyzing questions with AI (${i + 1}/${files.length}): ${file.name}`);
        const aiRes = (await generateAI({
          type: 'pyq-extract',
          subject: subjectName.trim(),
          pyqText: rawText,
          syllabusText: syllabusUnitsText.trim() || undefined,
        })) as { paperLabel?: string; questions?: RawAIQuestion[] };

        const label = (aiRes?.paperLabel || file.name.replace(/\.[^.]+$/, '')).trim();
        processedPapers.push(label);

        const rawQs = Array.isArray(aiRes?.questions) ? aiRes.questions : [];
        rawQs.forEach((q, idx) => {
          const marksNum = Number(q.marks);
          extractedAll.push({
            id: `${i}_${idx}_${Date.now().toString(36)}`,
            paperName: label,
            questionNumber: String(q.questionNumber || `Q${idx + 1}`).trim(),
            questionText: String(q.questionText || '').trim() || 'Extracted Question',
            marks: Number.isFinite(marksNum) && marksNum > 0 ? marksNum : 5,
            unit: String(q.unit || 'General Topics').trim(),
            topic: String(q.topic || 'Core Topic').trim(),
            questionType: normalizeQuestionType(q.questionType),
            isOptionalGroup: String(q.isOptionalGroup || '').trim(),
          });
        });
      }

      if (extractedAll.length === 0) {
        throw new Error('No questions could be parsed from the uploaded papers.');
      }

      setLowOcrFiles(lowConfidence);
      setPaperNames(processedPapers);
      setQuestions(extractedAll);
      toast.success(
        `Parsed ${extractedAll.length} questions across ${processedPapers.length} paper(s)!`
      );
    } catch (err) {
      console.error('PYQ analysis failed:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to analyze past papers.');
    } finally {
      setAnalyzing(false);
      setProgressLabel('');
    }
  };

  const aggregation = useMemo(() => {
    if (questions.length === 0) return null;
    return computePYQAggregation({
      subject: subjectName.trim() || 'Subject',
      branch,
      semester,
      papers: paperNames,
      questions,
    });
  }, [questions, subjectName, branch, semester, paperNames]);

  const updateQuestionField = (
    id: string,
    field: keyof ExtractedPYQQuestion,
    value: string | number
  ) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, [field]: value } : q))
    );
  };

  const removeQuestion = (id: string) => {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const handleSaveAndApplyToPlanner = async () => {
    if (!user || !aggregation) return;
    setSaving(true);
    try {
      await savePYQAnalysis(user.uid, aggregation);
      setSavedAnalyses((prev) => {
        const filtered = prev.filter((a) => a.subjectKey !== aggregation.subjectKey);
        return [aggregation, ...filtered];
      });
      toast.success('PYQ weightage saved and linked to Study Planner!');
      router.push(`/dashboard/planner?subject=${encodeURIComponent(aggregation.subject)}`);
    } catch (err) {
      console.error('Save PYQ failed:', err);
      toast.error('Could not save PYQ analysis.');
    } finally {
      setSaving(false);
    }
  };

  const handleGeneratePYQMockExam = async () => {
    if (!user || !aggregation) return;
    try {
      await savePYQAnalysis(user.uid, aggregation);
    } catch {
      // non-fatal before redirect
    }
    const topUnitsText = aggregation.unitStats
      .slice(0, 4)
      .map(
        (u) =>
          `- ${u.unit}: ${u.weightagePct}% weightage (${u.numericalPct}% practice/numericals). Key topics: ${u.sampleTopics.join(', ')}`
      )
      .join('\n');
    const repeatedText = aggregation.repeatedTopics
      .slice(0, 8)
      .map((t) => `- ${t.topic} (${t.unit}, appeared in ${t.paperCount}/${t.totalPapers} papers, ~${t.avgMarks} marks, ${t.dominantType})`)
      .join('\n');
    const sampleQuestionsText = aggregation.questions
      .slice(0, 15)
      .map((q) => `[${q.marks}M | ${q.unit}] ${q.questionText}`)
      .join('\n');

    const seedText = `HIGH-YIELD PYQ ANALYSIS FOR ${aggregation.subject.toUpperCase()}\n\nUNIT WEIGHTAGE:\n${topUnitsText}\n\nMOST REPEATED TOPICS:\n${repeatedText}\n\nEXTRACTED PAST QUESTIONS:\n${sampleQuestionsText}`;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(
        'noteshub_pyq_mock_seed',
        JSON.stringify({ subject: aggregation.subject, text: seedText })
      );
    }
    router.push(`/dashboard/ai-tools/workspace?from=pyq&subject=${encodeURIComponent(aggregation.subject)}`);
  };

  const loadSavedAnalysis = (rec: PYQAnalysisRecord) => {
    setSubjectName(rec.subject);
    setPaperNames(rec.papers || []);
    setQuestions(rec.questions || []);
    setLowOcrFiles([]);
    toast.success(`Loaded saved PYQ analysis for ${rec.subject}`);
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F6F6F3] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={36} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full flex flex-col gap-6">
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              High-Yield Exam Intelligence
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              Past-Paper (PYQ) Weightage Predictor
            </h1>
            <p className="text-sm text-[#575752]">
              Upload 2–3 past question papers to extract unit marks weightage, numerical ratios, and repeated topics.
            </p>
          </div>
          {savedAnalyses.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {savedAnalyses.slice(0, 4).map((rec) => (
                <button
                  key={rec.subjectKey}
                  type="button"
                  onClick={() => loadSavedAnalysis(rec)}
                  className="px-3 py-1.5 bg-white border border-[#E5E5DF] hover:border-[#1D4ED8] rounded-lg text-xs font-semibold text-[#141413] cursor-pointer"
                >
                  {rec.subject} ({rec.papers?.length || 1} PYQs)
                </button>
              ))}
            </div>
          )}
        </header>

        {/* Upload & Configuration Card */}
        <section className="bg-white border border-[#E5E5DF] rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#575752] block">Subject</label>
              {subjects.length > 0 && (
                <select
                  value={subjects.some((s) => s.name === subjectName) ? subjectName : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      handleSelectCurriculumSubject(e.target.value);
                    }
                  }}
                  className="w-full px-3 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs font-medium text-[#141413] mb-2"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                  <option value="__custom__">Custom Subject...</option>
                </select>
              )}
              <input
                type="text"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="e.g. Database Management Systems"
                className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs font-medium text-[#141413]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#575752] block">
                Syllabus Units (Optional — helps map questions to exact unit names)
              </label>
              <textarea
                rows={4}
                value={syllabusUnitsText}
                onChange={(e) => setSyllabusUnitsText(e.target.value)}
                placeholder={'Unit 1: ER Model\nUnit 2: Relational Algebra\nUnit 3: Normalization & Indexing'}
                className="w-full p-3 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-xs text-[#141413] resize-none"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4">
            <label className="flex-1 border-2 border-dashed border-[#D6D6CE] hover:border-[#1D4ED8] rounded-xl p-6 flex flex-col items-center justify-center text-center gap-2 cursor-pointer bg-[#FBFBF9] transition-colors">
              <UploadCloud size={28} className="text-[#1D4ED8]" />
              <p className="text-xs font-bold text-[#141413]">
                Select 2–3 Past Question Papers (PDF or Image)
              </p>
              <p className="text-[11px] text-[#575752]">
                Runs PDF text + Tesseract OCR locally in your browser before AI parsing
              </p>
              <input
                type="file"
                multiple
                accept=".pdf,image/*"
                onChange={handleFilesSelected}
                className="hidden"
              />
            </label>

            {files.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {files.map((f, idx) => (
                  <span
                    key={`${f.name}_${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#F6F6F3] border border-[#E5E5DF] rounded-lg text-[11px] font-medium text-[#141413]"
                  >
                    <FileText size={12} className="text-[#1D4ED8]" />
                    <span className="truncate max-w-[160px]">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={analyzing || files.length === 0}
              onClick={() => void handleAnalyzePapers()}
              className="w-full h-11 bg-[#141413] hover:bg-[#272725] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  {progressLabel || 'Analyzing Papers...'}
                </>
              ) : (
                <>
                  <Sparkles size={15} />
                  Predict Weightage & Repeat Topics
                </>
              )}
            </button>
          </div>
        </section>

        {lowOcrFiles.length > 0 && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>
              Low selectable text / OCR confidence detected in{' '}
              <strong>{lowOcrFiles.join(', ')}</strong>. Review or tweak marks/units in the table below before applying to your timetable.
            </span>
          </div>
        )}

        {aggregation && (
          <>
            {/* High-Yield 80/20 Summary Strip */}
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5">
                <span className="text-[11px] font-mono uppercase text-[#1D4ED8] flex items-center gap-1.5">
                  <Target size={13} /> 80/20 Coverage
                </span>
                <p className="text-2xl font-bold text-[#141413] mt-1">
                  Top 3 Units = {aggregation.top3CoveragePct}%
                </p>
                <p className="text-xs text-[#575752] mt-1">
                  Across {aggregation.papers.length} paper(s) · {aggregation.questions.length} parsed questions
                </p>
              </div>

              <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5">
                <span className="text-[11px] font-mono uppercase text-amber-600 flex items-center gap-1.5">
                  <Flame size={13} /> Paper Nature
                </span>
                <p className="text-2xl font-bold text-[#141413] mt-1 capitalize">
                  {aggregation.dominantStyle} ({aggregation.numericalOverallPct}% Practice)
                </p>
                <p className="text-xs text-[#575752] mt-1">
                  Numerical / derivation / code share vs. pure theory
                </p>
              </div>

              <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5 flex flex-col justify-between gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveAndApplyToPlanner()}
                  className="w-full h-10 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <CalendarRange size={14} />}
                  Apply Weightage to Timetable
                </button>
                <button
                  type="button"
                  onClick={() => void handleGeneratePYQMockExam()}
                  className="w-full h-9 bg-[#F6F6F3] hover:bg-[#EAEAE3] border border-[#E5E5DF] text-[#141413] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={13} />
                  Generate PYQ Mock Exam
                </button>
              </div>
            </section>

            {/* Charts & Top Repeated Topics */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white border border-[#E5E5DF] rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#141413]">
                  Unit Marks Weightage (%) & Numerical vs. Theory Split
                </h2>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={aggregation.unitStats} margin={{ top: 10, right: 16, left: 0, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5E5DF" />
                      <XAxis dataKey="unit" tick={{ fontSize: 11 }} interval={0} angle={-10} textAnchor="end" height={50} />
                      <YAxis tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="weightagePct" name="Marks Share %" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="numericalPct" name="Practice / Numerical %" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#E5E5DF] rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#141413]">Top Repeated Topics</h2>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {aggregation.repeatedTopics.slice(0, 8).map((t, idx) => (
                    <div
                      key={`${t.topic}_${idx}`}
                      className="p-3 rounded-xl bg-[#FBFBF9] border border-[#E5E5DF] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#141413] truncate">{t.topic}</span>
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-[#1D4ED8] text-[10px] font-bold shrink-0">
                          {t.paperCount}/{t.totalPapers} papers
                        </span>
                      </div>
                      <p className="text-[11px] text-[#575752]">
                        {t.unit} · ~{t.avgMarks} marks · <span className="capitalize">{t.dominantType.replace('_', ' ')}</span>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Editable Extracted Questions Table */}
            <section className="bg-white border border-[#E5E5DF] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#141413]">
                    Extracted Questions ({aggregation.questions.length}) — Editable
                  </h2>
                  <p className="text-xs text-[#575752]">
                    Tweak any unit, marks, question type, or OR-group below; charts recalculate automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setQuestions((prev) => [
                      ...prev,
                      {
                        id: `manual_${Date.now()}`,
                        paperName: paperNames[0] || 'Manual Paper',
                        questionNumber: `Q${prev.length + 1}`,
                        questionText: 'New question',
                        marks: 5,
                        unit: aggregation.unitStats[0]?.unit || 'Unit 1',
                        topic: 'Core Topic',
                        questionType: 'theory',
                        isOptionalGroup: '',
                      },
                    ])
                  }
                  className="px-3 py-1.5 bg-[#F6F6F3] hover:bg-[#EAEAE3] border border-[#E5E5DF] rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add Row
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E5DF] text-[#575752]">
                      <th className="py-2 pr-3">Paper</th>
                      <th className="py-2 pr-3">Question</th>
                      <th className="py-2 pr-3">Unit</th>
                      <th className="py-2 pr-3">Marks</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">OR Group</th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5DF]">
                    {questions.map((q) => (
                      <tr key={q.id}>
                        <td className="py-2 pr-3 text-[11px] text-[#575752] whitespace-nowrap">
                          {q.paperName} ({q.questionNumber})
                        </td>
                        <td className="py-2 pr-3 min-w-[220px]">
                          <input
                            type="text"
                            value={q.questionText}
                            onChange={(e) => updateQuestionField(q.id, 'questionText', e.target.value)}
                            className="w-full px-2 py-1 bg-[#FBFBF9] border border-[#E5E5DF] rounded text-xs"
                          />
                        </td>
                        <td className="py-2 pr-3 min-w-[150px]">
                          <input
                            type="text"
                            value={q.unit}
                            onChange={(e) => updateQuestionField(q.id, 'unit', e.target.value)}
                            className="w-full px-2 py-1 bg-[#FBFBF9] border border-[#E5E5DF] rounded text-xs"
                          />
                        </td>
                        <td className="py-2 pr-3 w-20">
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={q.marks}
                            onChange={(e) => updateQuestionField(q.id, 'marks', Number(e.target.value) || 1)}
                            className="w-16 px-2 py-1 bg-[#FBFBF9] border border-[#E5E5DF] rounded text-xs"
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <select
                            value={q.questionType}
                            onChange={(e) =>
                              updateQuestionField(q.id, 'questionType', e.target.value as PYQQuestionType)
                            }
                            className="px-2 py-1 bg-[#FBFBF9] border border-[#E5E5DF] rounded text-xs"
                          >
                            <option value="numerical">Numerical</option>
                            <option value="derivation">Derivation</option>
                            <option value="code_or_diagram">Code / Diagram</option>
                            <option value="theory">Theory</option>
                          </select>
                        </td>
                        <td className="py-2 pr-3 w-28">
                          <input
                            type="text"
                            value={q.isOptionalGroup}
                            placeholder="e.g. Q2_OR_Q3"
                            onChange={(e) => updateQuestionField(q.id, 'isOptionalGroup', e.target.value)}
                            className="w-24 px-2 py-1 bg-[#FBFBF9] border border-[#E5E5DF] rounded text-[11px]"
                          />
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            onClick={() => removeQuestion(q.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label="Remove question"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
