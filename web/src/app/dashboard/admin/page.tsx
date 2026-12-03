"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import Sidebar from '@/components/Sidebar';
import SemesterSubjectNotesGrid from '@/components/SemesterSubjectNotesGrid';
import UniversitySelect from '@/components/UniversitySelect';
import { verifyRealUniversity } from '@/lib/universities';
import { db } from '@/lib/firebase';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { deleteNoteCompletely, uploadFile } from '@/lib/storage';
import { extractTextFromPDF } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import {
  ALLOWED_CATEGORIES,
  buildNoteDuplicateKey,
  computeFileHash,
  formatSubjectLabel,
  getCurriculumSubjectSuggestions,
  GroupableNote,
  MAX_NOTE_SIZE_BYTES,
  normalizeSubjectKey,
  validateNoteUploadInput,
} from '@/lib/noteUtils';
import {
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  Sparkles,
  ShieldCheck,
  Layers,
} from 'lucide-react';

interface QueuedFile {
  id: string;
  file: File;
  contentHash: string;
  title: string;
  subject: string;
  category: string;
  status: 'pending' | 'uploading' | 'done' | 'error' | 'duplicate';
  error?: string;
}

interface CloudNote extends GroupableNote {
  id: string;
  title: string;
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
  const [university, setUniversity] = useState('');
  const [defaultCategory, setDefaultCategory] = useState<string>('Lecture notes');
  const [autoExtractText, setAutoExtractText] = useState(true);
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [uploadingAll, setUploadingAll] = useState(false);

  const [allNotes, setAllNotes] = useState<CloudNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(true);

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

  // Combine curriculum subjects + existing Firestore subjects for selected branch/semester
  const subjectSuggestions = useMemo(() => {
    const set = new Set<string>(getCurriculumSubjectSuggestions(branch, semester));
    allNotes.forEach((n) => {
      if ((n.semester?.toString() || '1') === semester && n.subject) {
        set.add(formatSubjectLabel(n.subject));
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [branch, semester, allNotes]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files);
    e.target.value = '';

    const subjectValue = formatSubjectLabel(defaultSubject || 'General');
    const existingHashes = new Set(
      allNotes.map((n) => n.contentHash).filter(Boolean)
    );
    const queuedHashes = new Set(queue.map((q) => q.contentHash));

    const newItems: QueuedFile[] = [];
    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      let contentHash = '';
      try {
        contentHash = await computeFileHash(file);
      } catch {
        contentHash = `${file.name}:${file.size}:${file.lastModified}`;
      }

      let status: QueuedFile['status'] = 'pending';
      let error: string | undefined;

      if (file.size <= 0) {
        status = 'error';
        error = 'Empty file (0 bytes).';
      } else if (file.size > MAX_NOTE_SIZE_BYTES) {
        status = 'error';
        error = 'Exceeds 25MB size limit.';
      } else if (existingHashes.has(contentHash) || queuedHashes.has(contentHash)) {
        status = 'duplicate';
        error = 'Duplicate file already exists or queued.';
      } else {
        queuedHashes.add(contentHash);
      }

      newItems.push({
        id: `${Date.now()}-${idx}-${file.name}`,
        file,
        contentHash,
        title: baseTitle,
        subject: subjectValue,
        category: defaultCategory,
        status,
        error,
      });
    }

    setQueue((prev) => [...prev, ...newItems]);
  };

  const updateQueueItem = (id: string, patch: Partial<QueuedFile>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUploadAll = async () => {
    if (!user || queue.length === 0 || uploadingAll) return;

    let resolvedUniversity: string | undefined = university.trim() || undefined;
    if (resolvedUniversity) {
      const check = await verifyRealUniversity(resolvedUniversity);
      if (!check.valid) {
        alert(check.message || 'Please select a verified existing university from the dropdown.');
        return;
      }
      resolvedUniversity = check.canonicalName || resolvedUniversity;
      setUniversity(resolvedUniversity);
    }

    setUploadingAll(true);
    const year = Math.ceil(Math.max(1, Number(semester) || 1) / 2).toString();
    const seenBatchKeys = new Set<string>();
    const seenBatchHashes = new Set<string>();

    for (const item of queue) {
      if (item.status === 'done' || item.status === 'duplicate') continue;

      const resolvedSubject = formatSubjectLabel(item.subject || defaultSubject || 'General');
      const resolvedTitle = item.title.trim() || item.file.name;
      const dupKey = buildNoteDuplicateKey(branch, semester, resolvedSubject, resolvedTitle);

      if (seenBatchHashes.has(item.contentHash) || seenBatchKeys.has(dupKey)) {
        updateQueueItem(item.id, {
          status: 'duplicate',
          error: 'Duplicate item inside this upload batch.',
        });
        continue;
      }

      try {
        validateNoteUploadInput({
          file: item.file,
          title: resolvedTitle,
          subject: resolvedSubject,
          branch,
          semester,
          university: resolvedUniversity,
          category: item.category,
        });
      } catch (validationErr: unknown) {
        updateQueueItem(item.id, {
          status: 'error',
          error: validationErr instanceof Error ? validationErr.message : String(validationErr),
        });
        continue;
      }

      seenBatchKeys.add(dupKey);
      seenBatchHashes.add(item.contentHash);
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
          title: resolvedTitle,
          subject: resolvedSubject,
          branch,
          semester,
          year,
          university: resolvedUniversity,
          category: item.category,
          description: extractedDescription || undefined,
          userId: user.uid,
        });

        updateQueueItem(item.id, { status: 'done' });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isDup = msg.toLowerCase().includes('duplicate');
        updateQueueItem(item.id, { status: isDup ? 'duplicate' : 'error', error: msg });
      }
    }

    setUploadingAll(false);
  };

  const handleDeleteNote = async (note: CloudNote) => {
    if (!window.confirm(`Delete "${note.title}" from Cloud Firestore & Storage?`)) return;
    try {
      await deleteNoteCompletely(note.id, note.filePath);
    } catch (err) {
      console.error('Failed to delete note:', err);
      alert('Only the uploader of this note can delete it under Firestore rules.');
    }
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const readyCount = queue.filter((q) => q.status === 'pending' || q.status === 'error').length;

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
              Organize and publish notes strictly by Semester and Subject (for example, all Computer Graphics notes grouped in Semester {semester}). Duplicate files and duplicate titles are blocked automatically.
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
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Subject Section (e.g. Computer Graphics)
              </label>
              <input
                type="text"
                list="admin-subject-suggestions"
                value={defaultSubject}
                onChange={(e) => setDefaultSubject(e.target.value)}
                placeholder="e.g. Computer Graphics"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-sm outline-none focus:border-indigo-500"
              />
              <datalist id="admin-subject-suggestions">
                {subjectSuggestions.map((subName) => (
                  <option key={subName} value={subName} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                University (Verified Existing · Optional)
              </label>
              <UniversitySelect
                value={university}
                onChange={setUniversity}
                placeholder="Search real university (e.g. SPPU, Mumbai University)..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Default Category*
              </label>
              <select
                value={defaultCategory}
                onChange={(e) => setDefaultCategory(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-sm outline-none focus:border-indigo-500"
              >
                {ALLOWED_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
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
              onChange={(e) => void handleFilesSelected(e)}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Upload size={22} />
            </div>
            <div className="text-center">
              <p className="text-sm font-bold text-slate-800">
                Select multiple Semester {semester} files
                {defaultSubject.trim() ? ` for ${formatSubjectLabel(defaultSubject)}` : ''} (PDF, PNG, JPG)
              </p>
              <p className="text-xs text-slate-400 font-medium mt-1">
                Up to 25MB per file • Duplicate files &amp; duplicate titles automatically blocked
              </p>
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
                    disabled={uploadingAll || readyCount === 0}
                    onClick={() => void handleUploadAll()}
                    className="px-5 py-2.5 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                  >
                    {uploadingAll ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                    {uploadingAll ? 'Uploading...' : `Publish ${readyCount} Notes`}
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {queue.map((item) => {
                  const duplicateInCloud = allNotes.some(
                    (n) =>
                      (n.semester?.toString() || '1') === semester &&
                      normalizeSubjectKey(n.subject || '') === normalizeSubjectKey(item.subject) &&
                      (n.title || '').trim().toLowerCase() === item.title.trim().toLowerCase()
                  );

                  return (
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
                        onChange={(e) => updateQueueItem(item.id, { title: e.target.value, status: item.status === 'duplicate' ? 'pending' : item.status })}
                        placeholder="Note Title"
                        className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      />
                      <input
                        type="text"
                        list="admin-subject-suggestions"
                        value={item.subject}
                        disabled={item.status === 'uploading' || item.status === 'done'}
                        onChange={(e) => updateQueueItem(item.id, { subject: e.target.value, status: item.status === 'duplicate' ? 'pending' : item.status })}
                        placeholder="Subject"
                        className="md:w-44 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      />
                      <select
                        value={item.category}
                        disabled={item.status === 'uploading' || item.status === 'done'}
                        onChange={(e) => updateQueueItem(item.id, { category: e.target.value })}
                        className="md:w-36 px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      >
                        {ALLOWED_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                      <div className="flex items-center justify-between md:justify-end gap-2 shrink-0">
                        {item.status === 'pending' && !duplicateInCloud && (
                          <span className="text-[10px] font-black text-slate-400 uppercase px-2 py-1 bg-slate-100 rounded-lg">Ready</span>
                        )}
                        {(item.status === 'duplicate' || (item.status === 'pending' && duplicateInCloud)) && (
                          <span
                            className="text-[10px] font-black text-amber-700 px-2 py-1 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-1"
                            title={item.error || 'Duplicate note already exists in this semester & subject'}
                          >
                            <AlertCircle size={10} /> Duplicate
                          </span>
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
                            <AlertCircle size={10} /> {item.error?.slice(0, 32) || 'Failed'}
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
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Live Semester -> Subject Organized Inventory */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#1E293B] flex items-center gap-2">
              <Layers size={18} className="text-indigo-600" />
              Published Notes Arranged by Semester &amp; Subject
            </h2>
          </div>

          {loadingNotes ? (
            <div className="flex justify-center py-12 bg-white rounded-3xl border border-slate-100">
              <Loader2 className="animate-spin text-slate-300" size={32} />
            </div>
          ) : (
            <SemesterSubjectNotesGrid
              notes={allNotes}
              currentUserId={user.uid}
              showCopyLink
              onOpenAI={(note) => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
              onDelete={(note) => void handleDeleteNote(note)}
              emptyMessage="No notes published for this semester or subject filter yet."
            />
          )}
        </section>
      </main>
    </div>
  );
}
