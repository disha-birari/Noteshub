"use client";

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Upload, FileText, Check, AlertCircle, Loader2, Sparkles, HelpCircle } from 'lucide-react';
import { uploadFile } from '@/lib/storage';
import { Button } from './ui/button';
import { GoogleGenerativeAI } from '@google/generative-ai';

interface UploadNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: any;
  userData: any;
  onUploadSuccess: () => void;
}

const UploadNoteModal: React.FC<UploadNoteModalProps> = ({ isOpen, onClose, user, userData, onUploadSuccess }) => {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [mounted, setMounted] = useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  // Browser FileReader file to base64 converter
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64Str = (reader.result as string).split(',')[1];
        resolve(base64Str);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  // Multimodal AI OCR Content Extraction
  const handleAIExtract = async () => {
    if (!file) return;

    setExtracting(true);
    setStatus('idle');
    try {
      const base64Data = await fileToBase64(file);
      const apiKey = process.env.NEXT_PUBLIC_GEMINI_API_KEY || "";
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });

      const response = await model.generateContent([
        {
          inlineData: {
            data: base64Data,
            mimeType: file.type
          }
        },
        "You are an expert document OCR and text extraction engine. Extract the entire text contents from this file perfectly, maintaining paragraph structures, mathematical formulas, code blocks, and syllabus headers. Do not summarize or add commentary. Just return the raw extracted text."
      ]);

      const extractedText = response.response.text();
      setDescription(extractedText);
      setShowPreview(true);
    } catch (error) {
      console.error("AI OCR Ingestion failed:", error);
      alert("AI OCR extraction failed. Please ensure your Gemini API key in .env.local is valid and configured.");
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setShowPreview(false);
      setDescription('');
      
      // Auto-extract note titles if empty
      const nameWithoutExt = e.target.files[0].name.replace(/\.[^/.]+$/, "");
      if (!title) setTitle(nameWithoutExt);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title || !subject || !user) return;

    setLoading(true);
    setStatus('idle');

    try {
      await uploadFile(file, {
        title,
        subject,
        description,
        branch: userData?.branch || 'general',
        semester: userData?.semester || '1',
        userId: user.uid,
      });
      
      setStatus('success');
      setTimeout(() => {
        onUploadSuccess();
        onClose();
        // Reset form
        setFile(null);
        setTitle('');
        setSubject('');
        setDescription('');
        setShowPreview(false);
        setStatus('idle');
      }, 2000);
    } catch (error) {
      console.error('Upload failed:', error);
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
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-650 rounded-xl flex items-center justify-center border border-indigo-100">
                    <Upload size={20} />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Upload New Note</h2>
                    <p className="text-xs text-slate-500 font-medium">Add to your {userData?.branch?.toUpperCase() || 'General'} library</p>
                  </div>
                </div>
                <button 
                  onClick={onClose}
                  className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Note Title</label>
                  <input
                    required
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Data Structures - Unit 1"
                    className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Subject</label>
                  <input
                    required
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Mathematics II"
                    className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl focus:border-indigo-500 transition-all font-semibold text-xs"
                  />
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
                          <p className="text-[10px] text-slate-400 font-semibold uppercase mt-1">Supports PDF, PNG, JPG (up to 10MB)</p>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* AI MULTIMODAL OCR CONTAINER */}
                {file && (
                  <div className="p-4 bg-slate-50 border border-slate-150 rounded-2xl space-y-4">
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

                    {/* Collapsible preview textarea */}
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
                        <p className="text-[9px] text-slate-400 font-semibold leading-relaxed">
                          Review and adjust the text. AI Summarizers, quizzes, and workspaces use this grounded metadata directly for scoring.
                        </p>
                      </motion.div>
                    )}
                  </div>
                )}

                <div className="pt-4">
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
                    className="flex items-center gap-2 p-4 bg-red-50 text-red-650 rounded-xl text-xs font-semibold border border-red-100"
                  >
                    <AlertCircle size={18} />
                    Failed to save notes assets. Check storage bucket boundaries.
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
