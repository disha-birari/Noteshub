"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Upload, FileText, Check, AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { uploadFile } from '@/lib/storage';
import { Button } from './ui/button';
import { extractTextFromPDF } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import { useMounted } from '@/hooks/useMounted';
import { getCurriculumSubjectSuggestions } from '@/lib/noteUtils';

interface UploadNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: { uid: string } | null;
  userData: { branch?: string; semester?: string } | null;
  onUploadSuccess: () => void;
}

const BRANCH_CHOICES = [
  { id: 'all', label: 'All Branches (Common)' },
  { id: 'cse', label: 'CSE / IT' },
  { id: 'ee', label: 'Electrical (EE)' },
  { id: 'me', label: 'Mechanical (ME)' },
  { id: 'civil', label: 'Civil' },
  { id: 'chemical', label: 'Chemical' },
];

const UploadNoteModal: React.FC<UploadNoteModalProps> = ({ isOpen, onClose, user, userData, onUploadSuccess }) => {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [selectedSemester, setSelectedSemester] = useState<string | null>(null);
  const branch = selectedBranch ?? (userData?.branch?.toLowerCase() || 'cse');
  const semester = selectedSemester ?? (userData?.semester?.toString() || '1');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const mounted = useMounted();

  if (!mounted) return null;

  const handleAIExtract = async () => {
    if (!file) return;

    setExtracting(true);
    setStatus('idle');
    try {
      let extractedText = "";

      if (file.type === "application/pdf") {
        extractedText = await extractTextFromPDF(file);
      } else if (file.type.startsWith("image/")) {
        extractedText = await extractTextFromImage(file);
      } else {
        throw new Error("Unsupported file format for browser-side text extraction. Please use a PDF or image file.");
      }

      setDescription(extractedText);
      setShowPreview(true);
    } catch (error: unknown) {
      console.error("AI OCR Ingestion failed:", error);
      const message = error instanceof Error ? error.message : String(error);
      alert("AI OCR extraction failed: " + message);
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setShowPreview(false);
      setDescription('');

      const nameWithoutExt = e.target.files[0].name.replace(/\.[^/.]+$/, "");
      if (!title) setTitle(nameWithoutExt);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title || !subject || !user) return;

    setLoading(true);
    setStatus('idle');
    setErrorMsg('');

    try {
      const year = Math.ceil(Math.max(1, Number(semester) || 1) / 2).toString();
      await uploadFile(file, {
        title,
        subject,
        description,
        branch: branch || 'all',
        semester: semester || '1',
        year,
        userId: user.uid,
      });

      setStatus('success');
      setTimeout(() => {
        onUploadSuccess();
        onClose();
        setFile(null);
        setTitle('');
        setSubject('');
        setDescription('');
        setShowPreview(false);
        setStatus('idle');
      }, 1500);
    } catch (error: unknown) {
      console.error('Upload failed:', error);
      setErrorMsg(error instanceof Error ? error.message : 'Failed to upload note. Check Supabase storage and Firestore rules.');
      setStatus('error');
    } finally {
      setLoading(false);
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
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] cursor-pointer"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-3xl shadow-2xl z-[101] overflow-hidden max-h-[90vh] overflow-y-auto"
          >
            <div className="p-8">
              <div className="flex justify-between items-center mb-6 border-b border-slate-50 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center border border-indigo-100">
                    <Upload size={20} />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Upload New Note</h2>
                    <p className="text-xs text-slate-500 font-medium">Available across devices via Cloud Storage</p>
                  </div>
                </div>
                <button
                  onClick={onClose}
                  className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Note Title</label>
                  <input
                    required
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Data Structures - Unit 1"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Subject</label>
                  <input
                    required
                    type="text"
                    list="upload-subject-suggestions"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Computer Graphics"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                  />
                  <datalist id="upload-subject-suggestions">
                    {getCurriculumSubjectSuggestions(branch, semester).map((subName) => (
                      <option key={subName} value={subName} />
                    ))}
                  </datalist>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Branch</label>
                    <select
                      value={branch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                    >
                      {BRANCH_CHOICES.map((b) => (
                        <option key={b.id} value={b.id}>{b.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Semester</label>
                    <select
                      value={semester}
                      onChange={(e) => setSelectedSemester(e.target.value)}
                      className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                    >
                      {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
                        <option key={s} value={s}>Semester {s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">File (PDF or Image)</label>
                  <div className={`relative border-2 border-dashed rounded-2xl p-6 transition-all flex flex-col items-center justify-center gap-3 cursor-pointer ${file ? 'border-green-500 bg-green-50/20' : 'border-slate-200 hover:border-indigo-400 bg-slate-50 hover:bg-slate-100/30'}`}>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      onChange={handleFileChange}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                    {file ? (
                      <>
                        <div className="w-11 h-11 bg-green-100 text-green-600 rounded-xl flex items-center justify-center border border-green-200 shadow-sm animate-bounce">
                          <FileText size={22} />
                        </div>
                        <div className="text-center">
                          <p className="font-bold text-green-700 truncate max-w-[200px] text-xs">{file.name}</p>
                          <p className="text-[10px] text-green-600 font-bold uppercase mt-0.5">{(file.size / (1024 * 1024)).toFixed(2)} MB • Ready</p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="w-11 h-11 bg-slate-200 text-slate-500 rounded-xl flex items-center justify-center">
                          <Upload size={22} />
                        </div>
                        <div className="text-center">
                          <p className="font-bold text-slate-700 text-xs">Click or drag to upload</p>
                          <p className="text-[10px] text-slate-400 font-semibold uppercase mt-1">Supports PDF, PNG, JPG (up to 25MB)</p>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {file && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-[9px] font-black text-indigo-500 uppercase tracking-widest block">AI Study Assistant</span>
                        <h4 className="font-bold text-slate-800 text-xs mt-0.5">Content Ingestion</h4>
                      </div>
                      <button
                        type="button"
                        disabled={extracting}
                        onClick={handleAIExtract}
                        className="px-3 h-9 bg-indigo-50 border border-indigo-100 hover:bg-indigo-100 text-indigo-600 font-bold rounded-xl text-[9px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-all disabled:opacity-50 shrink-0"
                      >
                        {extracting ? (
                          <>
                            <Loader2 className="animate-spin" size={12} /> Extractor Loading...
                          </>
                        ) : (
                          <>
                            <Sparkles size={12} className="animate-pulse" /> AI OCR Ingest
                          </>
                        )}
                      </button>
                    </div>

                    {(showPreview || description) && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="space-y-2"
                      >
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-wider block">
                          📝 Ingested Note Content (AI Grounding Preview)
                        </label>
                        <textarea
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="AI Grounding study text compiled by OCR..."
                          className="w-full h-32 p-3 bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-semibold text-xs text-slate-600 resize-none leading-relaxed shadow-inner"
                        />
                      </motion.div>
                    )}
                  </div>
                )}

                <div className="pt-2">
                  <Button
                    type="submit"
                    disabled={loading || !file || !title || !subject}
                    className={`w-full h-14 rounded-2xl font-bold flex items-center justify-center gap-2 text-white shadow-lg transition-all cursor-pointer ${status === 'success' ? 'bg-green-500 hover:bg-green-600 border border-green-600 shadow-green-100' : 'bg-slate-900 hover:bg-slate-800 shadow-slate-100'}`}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="animate-spin" size={20} />
                        Uploading note assets...
                      </>
                    ) : status === 'success' ? (
                      <>
                        <Check size={20} />
                        Note Saved Successfully!
                      </>
                    ) : (
                      <>
                        <Upload size={20} />
                        Confirm Library Upload
                      </>
                    )}
                  </Button>
                </div>

                {status === 'error' && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-2 p-4 bg-red-50 text-red-600 rounded-xl text-xs font-semibold border border-red-100"
                  >
                    <AlertCircle size={18} className="shrink-0" />
                    <span>{errorMsg || 'Failed to save notes assets.'}</span>
                  </motion.div>
                )}
              </form>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};

export default UploadNoteModal;
