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
import { confirmAction } from '@/components/ConfirmDialogProvider';
import { toast } from 'sonner';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { checkIsAdminRole, deleteNoteCompletely, openProtectedNote, uploadFile } from '@/lib/storage';
import { extractTextFromPDF } from '@/lib/pdfParser';
import { extractTextFromImage } from '@/lib/tesseractParser';
import {
  ALLOWED_CATEGORIES,
  buildNoteDuplicateKey,
  computeFileHash,
  formatSubjectLabel,
  getCurriculumSubjectSuggestions,
  GroupableNote,
  isImageFile,
  isPdfFile,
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
  Clock,
  Eye,
  Check,
  X,
  Lock,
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
  url?: string;
  uploadedBy?: string;
  author?: string;
  fileName?: string;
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
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [moderationBusyId, setModerationBusyId] = useState<string | null>(null);
  const [publishingAll, setPublishingAll] = useState(false);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'rejected'>('pending');

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;
    let active = true;
    checkIsAdminRole()
      .then((ok) => {
        if (active) {
          setIsAdmin(ok);
          if (!ok) setLoadingNotes(false);
        }
      })
      .catch(() => {
        if (active) {
          setIsAdmin(false);
          setLoadingNotes(false);
        }
      });
    return () => {
      active = false;
    };
  }, [user, mounted]);

  useEffect(() => {
    if (!user || !mounted || isAdmin !== true) return;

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
  }, [user, mounted, isAdmin]);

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
        toast.error(check.message || 'Please select a verified existing university from the dropdown.');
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
            if (isPdfFile(item.file)) {
              extractedDescription = (await extractTextFromPDF(item.file)).slice(0, 50000);
            } else if (isImageFile(item.file)) {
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
          contentHash: item.contentHash,
          userId: user.uid,
          status: 'published',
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
    const ok = await confirmAction({
      title: 'Delete Note Permanently?',
      description: `Delete "${note.title}" from Cloud Firestore & Storage? This cannot be undone.`,
      confirmLabel: 'Delete Note',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteNoteCompletely(note.id, note.filePath);
      toast.success(`Deleted "${note.title}".`);
    } catch (err) {
      console.error('Failed to delete note:', err);
      toast.error('Failed to delete note. Check your admin permissions and try again.');
    }
  };

  const handleApproveNote = async (note: CloudNote) => {
    if (!user) return;
    setModerationBusyId(note.id);
    try {
      await updateDoc(doc(db, 'notes', note.id), {
        status: 'published',
        moderatedBy: user.uid,
        moderatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Failed to approve note:', err);
      toast.error('Failed to approve note. Verify admin permissions.');
    } finally {
      setModerationBusyId(null);
    }
  };

  const handleConfirmRejectNote = async (note: CloudNote) => {
    if (!user) return;
    setModerationBusyId(note.id);
    try {
      const reason = rejectionReasonInput.trim() || 'Rejected by moderator.';
      await updateDoc(doc(db, 'notes', note.id), {
        status: 'rejected',
        rejectionReason: reason,
        moderatedBy: user.uid,
        moderatedAt: serverTimestamp(),
      });
      setRejectingId(null);
      setRejectionReasonInput('');
    } catch (err) {
      console.error('Failed to reject note:', err);
      toast.error('Failed to reject note.');
    } finally {
      setModerationBusyId(null);
    }
  };

  const handlePublishAllPending = async () => {
    if (!user || pendingModerationNotes.length === 0 || publishingAll) return;
    const ok = await confirmAction({
      title: 'Publish All Pending Notes?',
      description: `Approve and publish all ${pendingModerationNotes.length} pending / legacy notes to students?`,
      confirmLabel: 'Publish All',
    });
    if (!ok) return;
    setPublishingAll(true);
    try {
      await Promise.all(
        pendingModerationNotes.map((note) =>
          updateDoc(doc(db, 'notes', note.id), {
            status: 'published',
            moderatedBy: user.uid,
            moderatedAt: serverTimestamp(),
          })
        )
      );
    } catch (err) {
      console.error('Bulk publish failed:', err);
      toast.error('Some notes failed to publish. Please try again.');
    } finally {
      setPublishingAll(false);
    }
  };

  if (!mounted || loading || !user || isAdmin === null) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex">
        <Sidebar />
        <main className="flex-1 lg:ml-64 p-6 pt-20 lg:p-12 flex items-center justify-center">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Lock size={28} />
            </div>
            <h1 className="text-xl font-black text-slate-900">Admin Access Required</h1>
            <p className="text-sm text-slate-500">
              Pending notes are private under Firestore and Supabase Storage security rules. Only authorized moderators can access the moderation queue and direct publish controls.
            </p>
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="px-5 py-2.5 bg-slate-900 text-white text-xs font-bold rounded-xl hover:bg-black transition-all cursor-pointer"
            >
              Back to Dashboard
            </button>
          </div>
        </main>
      </div>
    );
  }

  const pendingModerationNotes = allNotes.filter((n) => !n.status || n.status === 'pending');
  const rejectedModerationNotes = allNotes.filter((n) => n.status === 'rejected');
  const publishedNotes = allNotes.filter((n) => n.status === 'published');
  const moderationList = queueFilter === 'pending' ? pendingModerationNotes : rejectedModerationNotes;
  const readyCount = queue.filter((q) => q.status === 'pending' || q.status === 'error').length;

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full flex flex-col gap-6">
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8] inline-flex items-center gap-1.5">
              <ShieldCheck size={13} /> Admin Moderation &amp; Repository
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              Semester-Wise Uploader &amp; Queue
            </h1>
            <p className="text-sm text-[#575752] max-w-2xl">
              Review private student submissions with signed URLs or batch-publish verified notes by Semester and Subject.
            </p>
          </div>
          <div className="px-4 py-2.5 bg-white border border-[#E5E5DF] rounded-xl text-right shrink-0">
            <span className="text-[11px] font-mono text-[#8A8A83] uppercase block">Total Cloud Notes</span>
            <span className="text-xl font-bold text-[#141413] tabular-nums">{allNotes.length}</span>
          </div>
        </header>

        {/* Bulk Upload Panel */}
        <section className="bg-white rounded-xl border border-[#E5E5DF] p-6 space-y-5">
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

        {/* Pending & Legacy Moderation Queue */}
        <section className="bg-white rounded-xl border border-[#E5E5DF] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Clock size={17} className="text-[#B45309]" />
                <h2 className="text-base font-bold text-[#141413]">Moderation Queue (Private Notes)</h2>
              </div>
              <p className="text-xs text-[#575752]">
                Student uploads and unapproved notes stay hidden in Firestore and private Supabase Storage until approved here.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex p-1 bg-[#F1F1EC] rounded-lg border border-[#E5E5DF]">
                <button
                  type="button"
                  onClick={() => setQueueFilter('pending')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    queueFilter === 'pending' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'
                  }`}
                >
                  Pending ({pendingModerationNotes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('rejected')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    queueFilter === 'rejected' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'
                  }`}
                >
                  Rejected ({rejectedModerationNotes.length})
                </button>
              </div>
              {pendingModerationNotes.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handlePublishAllPending()}
                  disabled={publishingAll}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  {publishingAll ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  Publish All Pending ({pendingModerationNotes.length})
                </button>
              )}
            </div>
          </div>

          {loadingNotes ? (
            <div className="flex justify-center py-8">
              <Loader2 className="animate-spin text-slate-300" size={28} />
            </div>
          ) : moderationList.length === 0 ? (
            <div className="py-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs font-semibold text-slate-400">
              {queueFilter === 'pending'
                ? 'No pending or legacy unapproved notes waiting for moderation.'
                : 'No rejected notes.'}
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {moderationList.map((note) => {
                const isBusy = moderationBusyId === note.id;
                const isRejectingThis = rejectingId === note.id;
                return (
                  <div
                    key={note.id}
                    className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col gap-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">{note.title}</span>
                          {!note.status && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-slate-200 text-slate-700">
                              Legacy (No Status)
                            </span>
                          )}
                          {note.status === 'pending' && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-100 text-amber-800">
                              Pending Private
                            </span>
                          )}
                          {note.status === 'rejected' && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-100 text-rose-700">
                              Rejected
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {formatSubjectLabel(note.subject || 'General')} • Sem {note.semester || '1'} • Branch {(note.branch || 'all').toUpperCase()}
                          {note.author ? ` • By ${note.author}` : ''}
                        </p>
                        {note.rejectionReason && (
                          <p className="text-xs font-semibold text-rose-600">Reason: {note.rejectionReason}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void openProtectedNote(note.id, note.url)}
                          className="px-3 py-1.5 bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                        >
                          <Eye size={13} /> Preview Signed URL
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApproveNote(note)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                        >
                          {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                          Approve &amp; Publish
                        </button>
                        {note.status !== 'rejected' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingId(isRejectingThis ? null : note.id);
                              setRejectionReasonInput('');
                            }}
                            className="px-3 py-1.5 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                          >
                            <X size={13} /> Reject
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteNote(note)}
                          className="px-3 py-1.5 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </div>

                    {isRejectingThis && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-200">
                        <input
                          type="text"
                          value={rejectionReasonInput}
                          onChange={(e) => setRejectionReasonInput(e.target.value)}
                          placeholder="Reason for rejection (visible only to uploader)..."
                          className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-rose-400"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleConfirmRejectNote(note)}
                          className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                          Confirm Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectionReasonInput('');
                          }}
                          className="px-3 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Semester -> Subject Organized Inventory */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#1E293B] flex items-center gap-2">
              <Layers size={18} className="text-indigo-600" />
              Published Notes Arranged by Semester &amp; Subject ({publishedNotes.length})
            </h2>
          </div>

          {loadingNotes ? (
            <div className="flex justify-center py-12 bg-white rounded-3xl border border-slate-100">
              <Loader2 className="animate-spin text-slate-300" size={32} />
            </div>
          ) : (
            <SemesterSubjectNotesGrid
              notes={publishedNotes}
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
