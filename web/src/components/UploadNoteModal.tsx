"use client";

import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Upload,
  FileText,
  Check,
  AlertCircle,
  Loader2,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Trash2,
} from 'lucide-react';
import { checkIsAdminRole, openProtectedNote, uploadFile } from '@/lib/storage';
import { Button } from './ui/button';
import UniversitySelect from './UniversitySelect';
import { verifyRealUniversity } from '@/lib/universities';
import { computePDFVisualHash, extractTextFromPDF } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import { useMounted } from '@/hooks/useMounted';
import {
  ALLOWED_CATEGORIES,
  areVisualHashesSimilar,
  buildNoteDuplicateKey,
  checkDuplicateNote,
  computeFileHash,
  computeImageVisualHash,
  computeTextHash,
  computeTextSimilarity,
  formatFileSize,
  formatSubjectLabel,
  getCurriculumSubjectSuggestions,
  MAX_NOTE_SIZE_BYTES,
  validateNoteUploadInput,
} from '@/lib/noteUtils';

interface UploadNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: { uid: string } | null;
  userData: { branch?: string; semester?: string; university?: string } | null;
  onUploadSuccess: () => void;
}

interface WizardFileItem {
  id: string;
  file: File;
  contentHash: string;
  textHash?: string;
  visualHash?: string;
  university: string;
  course: string;
  semester: string;
  subject: string;
  category: string;
  title: string;
  description: string;
  extracting: boolean;
  error?: string;
  publishedUrl?: string;
  publishedDocId?: string;
}

const BRANCH_CHOICES = [
  { id: 'all', label: 'All Branches (Common)' },
  { id: 'cse', label: 'Computer Science (CSE)' },
  { id: 'ee', label: 'Electrical (EE)' },
  { id: 'me', label: 'Mechanical (ME)' },
  { id: 'civil', label: 'Civil Engineering' },
  { id: 'chemical', label: 'Chemical Engineering' },
];

const UploadNoteModal: React.FC<UploadNoteModalProps> = ({
  isOpen,
  onClose,
  user,
  userData,
  onUploadSuccess,
}) => {
  const mounted = useMounted();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [items, setItems] = useState<WizardFileItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [globalError, setGlobalError] = useState('');

  const defaultBranch = userData?.branch?.toLowerCase() || 'cse';
  const defaultSemester = userData?.semester?.toString() || '1';
  const defaultUniversity = userData?.university || '';

  const subjectSuggestions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      getCurriculumSubjectSuggestions(item.course, item.semester).forEach((s) => set.add(s));
    });
    if (set.size === 0) {
      getCurriculumSubjectSuggestions(defaultBranch, defaultSemester).forEach((s) => set.add(s));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items, defaultBranch, defaultSemester]);

  if (!mounted) return null;

  const resetWizard = () => {
    setStep(1);
    setItems([]);
    setGlobalError('');
    setSubmitting(false);
  };

  const handleClose = () => {
    if (submitting) return;
    resetWizard();
    onClose();
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files);
    e.target.value = '';
    setGlobalError('');

    const existingHashes = new Set(items.map((it) => it.contentHash));
    const added: WizardFileItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.size <= 0) {
        setGlobalError(`"${file.name}" is empty (0 bytes) and was skipped.`);
        continue;
      }
      if (file.size > MAX_NOTE_SIZE_BYTES) {
        setGlobalError(`"${file.name}" exceeds the 25MB limit and was skipped.`);
        continue;
      }

      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) {
        setGlobalError(`"${file.name}" has an unsupported format. Use PDF, PNG, or JPG.`);
        continue;
      }

      const hash = await computeFileHash(file).catch(
        () => `${file.name}:${file.size}:${file.lastModified}`
      );
      if (existingHashes.has(hash)) {
        setGlobalError(`Duplicate file "${file.name}" is already in your upload list.`);
        continue;
      }
      existingHashes.add(hash);

      const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      added.push({
        id: `${Date.now()}-${i}-${file.name}`,
        file,
        contentHash: hash,
        university: defaultUniversity,
        course: defaultBranch,
        semester: defaultSemester,
        subject: '',
        category: 'Lecture notes',
        title: cleanTitle,
        description: '',
        extracting: false,
      });
    }

    setItems((prev) => [...prev, ...added]);
  };

  const updateItem = (id: string, patch: Partial<WizardFileItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleExtractText = async (item: WizardFileItem) => {
    updateItem(item.id, { extracting: true, error: undefined });
    try {
      let text = '';
      if (item.file.type === 'application/pdf' || item.file.name.toLowerCase().endsWith('.pdf')) {
        text = await extractTextFromPDF(item.file);
      } else {
        text = await extractTextFromImage(item.file);
      }
      updateItem(item.id, { description: text.slice(0, 50000), extracting: false });
    } catch (err: unknown) {
      updateItem(item.id, {
        extracting: false,
        error: err instanceof Error ? err.message : 'Text extraction failed.',
      });
    }
  };

  const handleVerifyAndPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || items.length === 0 || submitting) return;

    setGlobalError('');
    setSubmitting(true);

    const isAdmin = await checkIsAdminRole();

    // Phase 1: Verify all items' required Details, content hashes, & duplicate constraints before uploading anything
    const batchKeys = new Set<string>();
    const batchHashes = new Set<string>();
    const batchTextHashes = new Set<string>();
    const batchVisualHashes: string[] = [];
    const batchTexts: string[] = [];
    const preparedMeta = new Map<
      string,
      { description: string; textHash?: string; visualHash?: string; university?: string }
    >();
    let hasValidationError = false;

    for (const item of items) {
      updateItem(item.id, { error: undefined });

      try {
        const validated = validateNoteUploadInput({
          file: item.file,
          title: item.title,
          subject: item.subject,
          branch: item.course,
          semester: item.semester,
          university: item.university,
          category: item.category,
        });

        let verifiedUniversity = validated.university;
        if (verifiedUniversity) {
          const univCheck = await verifyRealUniversity(verifiedUniversity);
          if (!univCheck.valid) {
            throw new Error(univCheck.message || 'Please select a valid existing university.');
          }
          verifiedUniversity = univCheck.canonicalName || verifiedUniversity;
        }

        let finalDesc = item.description;
        const isPdf = validated.mimeType === 'application/pdf' || validated.fileExt === 'pdf';
        if (!finalDesc && isPdf) {
          try {
            finalDesc = (await extractTextFromPDF(item.file)).slice(0, 50000);
          } catch {
            // Non-blocking if PDF has scanned/handwritten images only
          }
        }

        const textHash = item.textHash ?? (await computeTextHash(finalDesc));
        let visualHash = item.visualHash;
        if (!visualHash) {
          if (isPdf && !textHash) {
            visualHash = await computePDFVisualHash(item.file);
          } else if (validated.mimeType.startsWith('image/')) {
            visualHash = await computeImageVisualHash(item.file);
          }
        }

        const dupKey = buildNoteDuplicateKey(
          validated.branch,
          validated.semester,
          validated.subject,
          validated.title
        );
        if (batchHashes.has(item.contentHash) || batchKeys.has(dupKey)) {
          throw new Error('Duplicate note inside this upload batch.');
        }
        if (textHash && batchTextHashes.has(textHash)) {
          throw new Error('Duplicate PDF content inside this upload batch.');
        }
        if (batchTexts.some((prevText) => computeTextSimilarity(finalDesc, prevText) >= 0.8)) {
          throw new Error('Duplicate PDF text content inside this upload batch.');
        }
        if (visualHash && batchVisualHashes.some((vh) => areVisualHashesSimilar(visualHash, vh))) {
          throw new Error('Duplicate handwritten/scanned page inside this upload batch.');
        }

        batchHashes.add(item.contentHash);
        batchKeys.add(dupKey);
        if (textHash) batchTextHashes.add(textHash);
        if (visualHash) batchVisualHashes.push(visualHash);
        if (finalDesc.trim()) batchTexts.push(finalDesc);

        const dupCheck = await checkDuplicateNote({
          branch: validated.branch,
          semester: validated.semester,
          subject: validated.subject,
          title: validated.title,
          userId: user.uid,
          isAdmin,
          contentHash: item.contentHash,
          textHash,
          visualHash,
          extractedText: finalDesc,
          fileName: item.file.name,
          fileSize: item.file.size,
        });

        if (dupCheck.isDuplicate) {
          throw new Error(dupCheck.reason || 'Duplicate note or duplicate PDF content already exists.');
        }

        preparedMeta.set(item.id, {
          description: finalDesc,
          textHash,
          visualHash,
          university: verifiedUniversity,
        });
        updateItem(item.id, {
          description: finalDesc,
          textHash,
          visualHash,
          ...(verifiedUniversity ? { university: verifiedUniversity } : {}),
        });
      } catch (err: unknown) {
        hasValidationError = true;
        updateItem(item.id, {
          error: err instanceof Error ? err.message : 'Please verify all required fields.',
        });
      }
    }

    if (hasValidationError) {
      setGlobalError('Please fix the highlighted duplicate or validation errors before publishing.');
      setSubmitting(false);
      return;
    }

    // Phase 2: All details & content checks passed — upload each file cleanly
    let allSucceeded = true;
    for (const item of items) {
      if (item.publishedDocId) continue;

      try {
        const meta = preparedMeta.get(item.id);
        const finalDesc = meta?.description ?? item.description;

        const year = Math.ceil(Math.max(1, Number(item.semester) || 1) / 2).toString();
        const res = await uploadFile(item.file, {
          title: item.title,
          subject: formatSubjectLabel(item.subject),
          branch: item.course,
          semester: item.semester,
          year,
          university: meta?.university ?? (item.university || undefined),
          category: item.category,
          description: finalDesc || undefined,
          textHash: meta?.textHash ?? item.textHash,
          visualHash: meta?.visualHash ?? item.visualHash,
          status: isAdmin ? 'published' : 'pending',
          userId: user.uid,
        });

        updateItem(item.id, {
          publishedUrl: res.publicUrl,
          publishedDocId: res.docId,
          description: finalDesc,
        });
      } catch (err: unknown) {
        allSucceeded = false;
        updateItem(item.id, {
          error: err instanceof Error ? err.message : 'Upload failed.',
        });
      }
    }

    setSubmitting(false);
    if (allSucceeded) {
      onUploadSuccess();
      setStep(3);
    } else {
      setGlobalError('Some files failed to publish. Review the error messages below.');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] cursor-pointer"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[95%] max-w-2xl bg-white rounded-3xl shadow-2xl z-[101] overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Modal Header & 3-Step Indicator */}
            <div className="px-6 py-4 border-b border-[#E5E5DF] bg-[#FBFBF9] shrink-0">
              <div className="flex justify-between items-center mb-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-[#EEF2FF] text-[#1D4ED8] rounded-lg flex items-center justify-center border border-[#C7D2FE]">
                    <Upload size={17} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#141413]">Upload Study Notes</h2>
                    <p className="text-xs text-[#575752]">
                      Step {step} of 3 · {step === 1 ? 'Select Files' : step === 2 ? 'Metadata & Dedupe' : 'Submitted'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-8 h-8 rounded-lg hover:bg-[#F1F1EC] flex items-center justify-center text-[#8A8A83] hover:text-[#141413] transition-colors cursor-pointer"
                >
                  <X size={17} />
                </button>
              </div>

              {/* Progress Stepper */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { num: 1, label: 'Upload' },
                  { num: 2, label: 'Details' },
                  { num: 3, label: 'Done' },
                ].map((s) => (
                  <div key={s.num} className="space-y-1">
                    <div
                      className={`h-1 rounded-full transition-colors ${
                        step > s.num ? 'bg-[#15803D]' : step === s.num ? 'bg-[#1D4ED8]' : 'bg-[#E5E5DF]'
                      }`}
                    />
                    <span
                      className={`text-[11px] font-medium block ${
                        step === s.num
                          ? 'text-[#1D4ED8]'
                          : step > s.num
                          ? 'text-[#15803D]'
                          : 'text-[#8A8A83]'
                      }`}
                    >
                      0{s.num}. {s.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Wizard Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {globalError && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-600 flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{globalError}</span>
                </div>
              )}

              {/* STEP 1 OF 3: UPLOAD */}
              {step === 1 && (
                <div className="space-y-5">
                  <div className="relative border border-dashed border-[#D6D6CE] hover:border-[#1D4ED8] rounded-xl p-8 bg-[#FBFBF9] transition-colors flex flex-col items-center justify-center gap-3 cursor-pointer">
                    <input
                      type="file"
                      multiple
                      accept=".pdf,image/*"
                      onChange={(e) => void handleFilesSelected(e)}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    <div className="w-11 h-11 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center">
                      <Upload size={20} />
                    </div>
                    <div className="text-center">
                      <p className="font-semibold text-[#141413] text-sm">
                        Click or drag PDF or handwritten image notes here
                      </p>
                      <p className="text-xs text-[#8A8A83] mt-1">
                        PDF, PNG, JPG up to 25 MB per file · Batch selection supported
                      </p>
                    </div>
                  </div>

                  {items.length > 0 && (
                    <div className="space-y-2.5">
                      <span className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                        Selected Documents ({items.length})
                      </span>
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center shrink-0">
                              <FileText size={18} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">{item.file.name}</p>
                              <p className="text-[11px] font-semibold text-slate-400">
                                {formatFileSize(item.file.size)} ·{' '}
                                <span className="text-emerald-600 font-bold">Saved locally</span>
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="p-2 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 flex justify-end">
                    <Button
                      type="button"
                      disabled={items.length === 0}
                      onClick={() => setStep(2)}
                      className="h-12 px-6 bg-[#1E293B] hover:bg-black text-white rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-40"
                    >
                      Continue to Details
                      <ArrowRight size={16} />
                    </Button>
                  </div>
                </div>
              )}

              {/* STEP 2 OF 3: DETAILS */}
              {step === 2 && (
                <form onSubmit={handleVerifyAndPublish} className="space-y-6">
                  {items.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`p-5 rounded-2xl border space-y-4 ${
                        item.error ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      {/* File Header Card */}
                      <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/70">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 bg-white border border-slate-200 text-indigo-600 rounded-xl flex items-center justify-center shrink-0">
                            <FileText size={18} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {item.file.name}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                              <span>{formatFileSize(item.file.size)}</span>
                              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-black">
                                Saved
                              </span>
                              <span className="text-slate-400">File {idx + 1}</span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={item.extracting}
                          onClick={() => void handleExtractText(item)}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-100 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {item.extracting ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Sparkles size={12} />
                          )}
                          {item.description ? 'Extracted' : 'Extract Text'}
                        </button>
                      </div>

                      {item.error && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-600 flex items-center gap-2">
                          <AlertCircle size={14} className="shrink-0" />
                          <span>{item.error}</span>
                        </div>
                      )}

                      {/* University & Course */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                            University (Verified Existing)
                          </label>
                          <UniversitySelect
                            value={item.university}
                            onChange={(val) => updateItem(item.id, { university: val })}
                            placeholder="Search real university (e.g. SPPU, IIT Bombay)..."
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                            Course*
                          </label>
                          <select
                            required
                            value={item.course}
                            onChange={(e) => updateItem(item.id, { course: e.target.value })}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                          >
                            {BRANCH_CHOICES.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Semester, Subject*, Category* */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                            Semester*
                          </label>
                          <select
                            required
                            value={item.semester}
                            onChange={(e) => updateItem(item.id, { semester: e.target.value })}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                          >
                            {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
                              <option key={s} value={s}>
                                Semester {s}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                            Subject*
                          </label>
                          <input
                            required
                            type="text"
                            list="wizard-subject-suggestions"
                            value={item.subject}
                            onChange={(e) => updateItem(item.id, { subject: e.target.value })}
                            placeholder="e.g. Computer Graphics"
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                            Category*
                          </label>
                          <select
                            required
                            value={item.category}
                            onChange={(e) => updateItem(item.id, { category: e.target.value })}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                          >
                            {ALLOWED_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Title* */}
                      <div className="space-y-1">
                        <label className="text-xs font-black text-slate-600 uppercase tracking-wider block">
                          Title*
                        </label>
                        <input
                          required
                          type="text"
                          value={item.title}
                          onChange={(e) => updateItem(item.id, { title: e.target.value })}
                          placeholder="e.g. CGR ut1 notes from college"
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                        />
                        <p className="text-[11px] text-slate-400 font-medium">
                          Give your document a clear, descriptive title. We may refine it with AI later.
                        </p>
                      </div>
                    </div>
                  ))}

                  <datalist id="wizard-subject-suggestions">
                    {subjectSuggestions.map((subName) => (
                      <option key={subName} value={subName} />
                    ))}
                  </datalist>

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setStep(1)}
                      className="h-12 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ArrowLeft size={16} /> Back
                    </button>

                    <Button
                      type="submit"
                      disabled={submitting || items.length === 0}
                      className="h-10 px-5 bg-[#141413] hover:bg-[#272725] text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="animate-spin" size={14} /> Verifying &amp; Uploading...
                        </>
                      ) : (
                        <>
                          <Check size={14} /> Verify &amp; Submit ({items.length})
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              )}

              {/* STEP 3 OF 3: DONE */}
              {step === 3 && (
                <div className="space-y-6 py-2">
                  <div className="text-center space-y-2">
                    <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto border border-emerald-100">
                      <CheckCircle2 size={34} />
                    </div>
                    <h3 className="text-xl font-black text-slate-900">Notes Submitted Privately!</h3>
                    <p className="text-xs text-slate-500 font-medium">
                      Uploaded to a private encrypted bucket with moderation enabled. Pending notes stay private to you &amp; admins until approved and published.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl border border-emerald-100 bg-emerald-50/30 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-800 truncate">{item.title}</p>
                          <p className="text-[11px] font-semibold text-slate-500">
                            {item.category} · {item.subject} · Sem {item.semester}
                            {item.university ? ` · ${item.university}` : ''}
                          </p>
                        </div>
                        {item.publishedDocId && (
                          <button
                            type="button"
                            onClick={() => void openProtectedNote(item.publishedDocId, item.publishedUrl)}
                            className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:text-indigo-600 shrink-0 cursor-pointer"
                          >
                            Preview (Signed)
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={resetWizard}
                      className="h-11 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs cursor-pointer"
                    >
                      Upload More
                    </button>
                    <Button
                      type="button"
                      onClick={handleClose}
                      className="h-11 px-6 bg-[#1E293B] hover:bg-black text-white rounded-xl font-bold text-xs cursor-pointer"
                    >
                      Done
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};

export default UploadNoteModal;
