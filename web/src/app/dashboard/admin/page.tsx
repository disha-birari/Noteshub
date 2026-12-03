"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import Sidebar from '@/components/Sidebar';
import { db } from '@/lib/firebase';
import { collection, deleteDoc, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { uploadFile } from '@/lib/storage';
import { extractTextFromPDF } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import {
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  Copy,
  Check,
  Layers
} from 'lucide-react';

interface QueuedFile {
  id: string;
  file: File;
  title: string;
  subject: string;
  status: 'pending' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface CloudNote {
  id: string;
  title: string;
  subject?: string;
  branch?: string;
  semester?: string;
  url: string;
  uploadedBy?: string;
}

const BRANCH_OPTIONS = [
  { id: 'all', label: 'All Branches (Common)' },
  { id: 'cse', label: 'Computer Science (CSE)' },
  { id: 'ee', label: 'Electrical (EE)' },
  { id: 'me', label: 'Mechanical (ME)' },
  { id: 'civil', label: 'Civil Engineering' },
  { id: 'chemical', label: 'Chemical Engineering' },
];

export default function AdminUploadPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();

  const [branch, setBranch] = useState('cse');
  const [semester, setSemester] = useState('1');
  const [defaultSubject, setDefaultSubject] = useState('');
  const [autoExtractText, setAutoExtractText] = useState(true);
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [uploadingAll, setUploadingAll] = useState(false);

  const [allNotes, setAllNotes] = useState<CloudNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(true);
  const [filterSem, setFilterSem] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;

    const q = query(collection(db, 'notes'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CloudNote, 'id'>),
        }));
        setAllNotes(docs);
        setLoadingNotes(false);
      },
      (err) => {
        console.error('Error loading notes:', err);
        setLoadingNotes(false);
      }
    );

    return () => unsubscribe();
  }, [user, mounted]);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files);
    const items: QueuedFile[] = files.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      file,
      title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
      subject: defaultSubject.trim() || 'General',
      status: 'pending',
    }));
    setQueue((prev) => [...prev, ...items]);
    e.target.value = '';
  };

  const updateQueueItem = (id: string, patch: Partial<QueuedFile>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUploadAll = async () => {
    if (!user || queue.length === 0 || uploadingAll) return;

    setUploadingAll(true);
    const year = Math.ceil(Math.max(1, Number(semester) || 1) / 2).toString();

    for (const item of queue) {
      if (item.status === 'done') continue;
      updateQueueItem(item.id, { status: 'uploading', error: undefined });

      try {
        let extractedDescription = '';
        if (autoExtractText) {
          try {
            if (item.file.type === 'application/pdf') {
              extractedDescription = (await extractTextFromPDF(item.file)).slice(0, 50000);
            } else if (item.file.type.startsWith('image/')) {
              extractedDescription = (await extractTextFromImage(item.file)).slice(0, 50000);
            }
          } catch (ocrErr) {
            console.warn('Skipping text extraction for', item.file.name, ocrErr);
          }
        }

        await uploadFile(item.file, {
          title: item.title.trim() || item.file.name,
          subject: item.subject.trim() || defaultSubject.trim() || 'General',
          branch,
          semester,
          year,
          description: extractedDescription || undefined,
          userId: user.uid,
        });

        updateQueueItem(item.id, { status: 'done' });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        updateQueueItem(item.id, { status: 'error', error: msg });
      }
    }

    setUploadingAll(false);
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!window.confirm('Delete this note from Cloud Firestore?')) return;
    try {
      await deleteDoc(doc(db, 'notes', noteId));
    } catch (err) {
      console.error('Failed to delete note:', err);
      alert('Only the uploader of this note can delete it under Firestore rules.');
    }
  };

  const handleCopyUrl = (id: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const filteredNotes =
    filterSem === 'all' ? allNotes : allNotes.filter((n) => n.semester?.toString() === filterSem);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-6xl mx-auto flex flex-col gap-8">
        <header className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-8 rounded-3xl text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 text-[10px] font-black uppercase rounded-full tracking-widest inline-flex items-center gap-1.5">
              <ShieldCheck size={12} /> Admin Cloud Repository
            </span>
            <h1 className="text-3xl font-black">Semester-Wise Notes Uploader</h1>
            <p className="text-slate-300 text-sm max-w-2xl">
              Bulk-upload PDF and image notes organized by branch and semester. Files are stored in public Supabase Cloud Storage and indexed in Firestore so students see them from anywhere.
            </p>
          </div>
          <div className="px-4 py-3 bg-white/10 border border-white/10 rounded-2xl text-right shrink-0">
            <span className="text-[10px] font-black text-indigo-300 uppercase tracking-widest block">Total Cloud Notes</span>
            <span className="text-2xl font-black">{allNotes.length}</span>
          </div>
        </header>

        {/* Bulk Upload Panel */}
        <section className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 lg:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Target Branch</label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-sm outline-none focus:border-indigo-500"
              >
                {BRANCH_OPTIONS.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Target Semester</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-sm outline-none focus:border-indigo-500"
              >
                {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
                  <option key={s} value={s}>Semester {s}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">Default Subject (for batch)</label>
              <input
                type="text"
                value={defaultSubject}
                onChange={(e) => setDefaultSubject(e.target.value)}
                placeholder="e.g. Data Structures"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-sm outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-600 cursor-pointer w-fit">
            <input
              type="checkbox"
              checked={autoExtractText}
              onChange={(e) => setAutoExtractText(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 rounded"
            />
            <Sparkles size={14} className="text-indigo-600" />
            Automatically extract PDF/Image text for AI Summarizer, Flashcards, Quiz &amp; Blueprint grounding
          </label>

          {/* Multi-file Dropzone */}
          <div className="relative border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-8 bg-slate-50/70 transition-all flex flex-col items-center justify-center gap-3 cursor-pointer">
            <input
              type="file"
              multiple
              accept=".pdf,image/*"
              onChange={handleFilesSelected}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Upload size={22} />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-slate-800">Select multiple Semester {semester} files (PDF, PNG, JPG)</p>
              <p className="text-xs text-slate-400 font-medium mt-1">Up to 25MB per file • Stored globally in Supabase + Firestore</p>
            </div>
          </div>

          {/* Upload Queue */}
          {queue.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">
                  Upload Queue ({queue.length} files)
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingAll}
                    onClick={() => setQueue([])}
                    className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                  >
                    Clear Queue
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAll}
                    onClick={handleUploadAll}
                    className="px-5 py-2.5 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                  >
                    {uploadingAll ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                    {uploadingAll ? 'Uploading...' : `Publish ${queue.filter((q) => q.status !== 'done').length} Notes`}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/40 flex flex-col md:flex-row items-stretch md:items-center gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 md:w-1/4">
                      <FileText size={16} className="text-indigo-500 shrink-0" />
                      <span className="text-xs font-semibold text-slate-600 truncate">{item.file.name}</span>
                    </div>
                    <input
                      type="text"
                      value={item.title}
                      disabled={item.status === 'uploading' || item.status === 'done'}
                      onChange={(e) => updateQueueItem(item.id, { title: e.target.value })}
                      placeholder="Note Title"
                      className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                    <input
                      type="text"
                      value={item.subject}
                      disabled={item.status === 'uploading' || item.status === 'done'}
                      onChange={(e) => updateQueueItem(item.id, { subject: e.target.value })}
                      placeholder="Subject"
                      className="md:w-44 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                    <div className="flex items-center justify-between md:justify-end gap-2 shrink-0">
                      {item.status === 'pending' && (
                        <span className="text-[10px] font-black text-slate-400 uppercase px-2 py-1 bg-slate-100 rounded-lg">Ready</span>
                      )}
                      {item.status === 'uploading' && (
                        <span className="text-[10px] font-black text-indigo-600 uppercase px-2 py-1 bg-indigo-50 rounded-lg flex items-center gap-1">
                          <Loader2 size={10} className="animate-spin" /> Uploading
                        </span>
                      )}
                      {item.status === 'done' && (
                        <span className="text-[10px] font-black text-emerald-600 uppercase px-2 py-1 bg-emerald-50 rounded-lg flex items-center gap-1">
                          <CheckCircle2 size={10} /> Live
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="text-[10px] font-black text-rose-600 px-2 py-1 bg-rose-50 rounded-lg flex items-center gap-1" title={item.error}>
                          <AlertCircle size={10} /> {item.error?.slice(0, 30) || 'Failed'}
                        </span>
                      )}
                      {item.status !== 'uploading' && (
                        <button
                          type="button"
                          onClick={() => removeQueueItem(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Live Semester-Wise Inventory */}
        <section className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 lg:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-[#1E293B] flex items-center gap-2">
              <Layers size={18} className="text-indigo-600" />
              Published Notes Across All Semesters
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {['all', '1', '2', '3', '4', '5', '6', '7', '8'].map((sem) => (
                <button
                  key={sem}
                  onClick={() => setFilterSem(sem)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    filterSem === sem
                      ? 'bg-[#1E293B] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {sem === 'all' ? 'All' : `Sem ${sem}`}
                </button>
              ))}
            </div>
          </div>

          {loadingNotes ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-slate-300" size={32} />
            </div>
          ) : filteredNotes.length > 0 ? (
            <div className="space-y-3">
              {filteredNotes.map((note) => (
                <div
                  key={note.id}
                  className="p-4 rounded-2xl border border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#1E293B] truncate">{note.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 rounded-md">
                        {note.branch?.toUpperCase() || 'ALL'}
                      </span>
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md">
                        Sem {note.semester || '1'}
                      </span>
                      <span>{note.subject || 'General'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleCopyUrl(note.id, note.url)}
                      className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:text-indigo-600 flex items-center gap-1 cursor-pointer"
                      title="Copy public file URL"
                    >
                      {copiedId === note.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                      {copiedId === note.id ? 'Copied' : 'Link'}
                    </button>
                    <button
                      onClick={() => window.open(note.url, '_blank')}
                      className="px-3 py-2 bg-[#1E293B] text-white rounded-xl text-xs font-bold hover:bg-black flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink size={14} /> Open
                    </button>
                    {note.uploadedBy === user.uid && (
                      <button
                        onClick={() => handleDeleteNote(note.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"
                        title="Delete note"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 text-sm font-semibold">
              No notes published for this semester filter yet.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
