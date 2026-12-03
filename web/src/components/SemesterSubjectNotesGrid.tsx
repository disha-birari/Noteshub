"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Search,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALLOWED_CATEGORIES,
  formatSubjectLabel,
  GroupableNote,
  groupNotesBySemesterAndSubject,
  matchesStructuredNoteSearch,
  normalizeSubjectKey,
} from '@/lib/noteUtils';
import { openProtectedNote } from '@/lib/storage';
import {
  incrementDownload,
  incrementView,
  subscribeDownloadedNotes,
  subscribeLikedNotes,
  toggleLike,
} from '@/lib/engagement';

interface SemesterSubjectNotesGridProps<T extends GroupableNote> {
  notes: T[];
  currentUserId?: string;
  initialSemester?: string;
  initialSubject?: string;
  initialBranch?: string;
  onOpenAI?: (note: T) => void;
  onBookmark?: (note: T) => void;
  onDelete?: (note: T) => void;
  showCopyLink?: boolean;
  emptyMessage?: string;
}

export default function SemesterSubjectNotesGrid<T extends GroupableNote & { uploadedBy?: string }>({
  notes,
  currentUserId,
  initialSemester = 'all',
  initialSubject = 'all',
  initialBranch = 'all',
  onOpenAI,
  onBookmark,
  onDelete,
  showCopyLink = false,
  emptyMessage = 'No notes found matching your filters.',
}: SemesterSubjectNotesGridProps<T>) {
  const [semesterFilter, setSemesterFilter] = useState<string>(initialSemester);
  const [branchFilter, setBranchFilter] = useState<string>(initialBranch.toLowerCase());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [universityFilter, setUniversityFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>(
    initialSubject === 'all' ? 'all' : normalizeSubjectKey(initialSubject)
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [collapsedSubjects, setCollapsedSubjects] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!currentUserId) return;
    const unsubLikes = subscribeLikedNotes(currentUserId, (ids) => setLikedIds(ids));
    const unsubDownloads = subscribeDownloadedNotes(currentUserId, (ids) => setDownloadedIds(ids));
    return () => {
      unsubLikes();
      unsubDownloads();
    };
  }, [currentUserId]);

  const availableUniversities = useMemo(() => {
    const set = new Set<string>();
    notes.forEach((n) => {
      if (n.university?.trim()) set.add(n.university.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const branchFilteredNotes = useMemo(() => {
    return notes.filter((note) => {
      if (branchFilter !== 'all') {
        const b = (note.branch || 'general').toLowerCase();
        if (b !== branchFilter && b !== 'all') return false;
      }
      if (semesterFilter !== 'all') {
        if ((note.semester?.toString() || '1') !== semesterFilter) return false;
      }
      if (categoryFilter !== 'all') {
        if ((note.category || 'Lecture notes').toLowerCase() !== categoryFilter.toLowerCase()) return false;
      }
      if (universityFilter !== 'all') {
        if ((note.university || '').trim().toLowerCase() !== universityFilter.toLowerCase()) return false;
      }
      if (searchQuery.trim() && !matchesStructuredNoteSearch(note, searchQuery)) {
        return false;
      }
      return true;
    });
  }, [notes, branchFilter, semesterFilter, categoryFilter, universityFilter, searchQuery]);

  // Collect available canonical subjects for the active semester/branch filter
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const note of branchFilteredNotes) {
      const label = formatSubjectLabel(note.subject || 'General');
      const key = normalizeSubjectKey(label);
      if (!map.has(key)) map.set(key, label);
    }
    return Array.from(map.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
      );
  }, [branchFilteredNotes]);

  const effectiveSubjectFilter =
    subjectFilter !== 'all' && availableSubjects.some((s) => s.key === subjectFilter)
      ? subjectFilter
      : 'all';

  const fullyFilteredNotes = useMemo(() => {
    if (effectiveSubjectFilter === 'all') return branchFilteredNotes;
    return branchFilteredNotes.filter(
      (n) => normalizeSubjectKey(n.subject || 'General') === effectiveSubjectFilter
    );
  }, [branchFilteredNotes, effectiveSubjectFilter]);

  const semesterGroups = useMemo(
    () => groupNotesBySemesterAndSubject(fullyFilteredNotes),
    [fullyFilteredNotes]
  );

  const toggleSubjectCollapse = (sectionId: string) => {
    setCollapsedSubjects((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }));
  };

  const setAllCollapsed = (collapsed: boolean) => {
    if (!collapsed) {
      setCollapsedSubjects({});
      return;
    }
    const next: Record<string, boolean> = {};
    semesterGroups.forEach((sg) => {
      sg.subjects.forEach((sub) => {
        next[`${sg.semester}-${sub.subjectKey}`] = true;
      });
    });
    setCollapsedSubjects(next);
  };

  const handleCopy = (id: string, url?: string) => {
    if (!url) return;
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Filter Controls */}
      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by subject, title, university (e.g. SPPU), or file name..."
              className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setSubjectFilter('all');
            }}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="all">All Branches</option>
            <option value="cse">CSE / IT</option>
            <option value="ee">Electrical (EE)</option>
            <option value="me">Mechanical (ME)</option>
            <option value="civil">Civil</option>
            <option value="chemical">Chemical</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubjectFilter('all');
            }}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="all">All Categories</option>
            {ALLOWED_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {availableUniversities.length > 0 && (
            <select
              value={universityFilter}
              onChange={(e) => {
                setUniversityFilter(e.target.value);
                setSubjectFilter('all');
              }}
              className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 max-w-[220px]"
            >
              <option value="all">All Universities</option>
              {availableUniversities.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Semester Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {['all', '1', '2', '3', '4', '5', '6', '7', '8'].map((sem) => (
            <button
              key={sem}
              type="button"
              onClick={() => {
                setSemesterFilter(sem);
                setSubjectFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                semesterFilter === sem
                  ? 'bg-[#1E293B] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {sem === 'all' ? 'All Semesters' : `Sem ${sem}`}
            </button>
          ))}
        </div>

        {/* Subject Quick-Select Pills */}
        {availableSubjects.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider mr-1">
              Subjects:
            </span>
            <button
              type="button"
              onClick={() => setSubjectFilter('all')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-all ${
                effectiveSubjectFilter === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
              }`}
            >
              All ({branchFilteredNotes.length})
            </button>
            {availableSubjects.map((sub) => (
              <button
                key={sub.key}
                type="button"
                onClick={() => setSubjectFilter(sub.key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-all ${
                  effectiveSubjectFilter === sub.key
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {sub.label}
              </button>
            ))}

            {semesterGroups.some((sg) => sg.subjects.length > 1) && (
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAllCollapsed(false)}
                  className="px-2 py-1 text-[10px] font-bold text-indigo-600 hover:bg-indigo-50 rounded-md cursor-pointer"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={() => setAllCollapsed(true)}
                  className="px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  Collapse All
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Semester -> Subject Sections */}
      {semesterGroups.length > 0 ? (
        <div className="space-y-8">
          {semesterGroups.map((semGroup) => (
            <section key={semGroup.semester} className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h3 className="text-base font-black text-[#1E293B] flex items-center gap-2">
                  <span className="px-2.5 py-1 bg-[#1E293B] text-white text-[11px] font-black rounded-lg uppercase tracking-wider">
                    Semester {semGroup.semester}
                  </span>
                  <span className="text-xs font-bold text-slate-400">
                    {semGroup.subjects.length} {semGroup.subjects.length === 1 ? 'Subject' : 'Subjects'} • {semGroup.totalNotes} {semGroup.totalNotes === 1 ? 'Note' : 'Notes'}
                  </span>
                </h3>
              </div>

              <div className="space-y-4">
                {semGroup.subjects.map((subGroup) => {
                  const sectionId = `${semGroup.semester}-${subGroup.subjectKey}`;
                  const isCollapsed = !!collapsedSubjects[sectionId];

                  return (
                    <div
                      key={sectionId}
                      className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSubjectCollapse(sectionId)}
                        className="w-full px-6 py-4 bg-slate-50/70 hover:bg-slate-100/70 transition-colors flex items-center justify-between gap-4 cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                            <BookOpen size={18} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-black text-[#1E293B] truncate">
                              {subGroup.subjectLabel}
                            </h4>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              Semester {semGroup.semester} • {subGroup.notes.length}{' '}
                              {subGroup.notes.length === 1 ? 'Note' : 'Notes'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-slate-400">
                          <span className="px-2.5 py-1 bg-white border border-slate-200 rounded-full text-[10px] font-black text-indigo-600">
                            {subGroup.notes.length}
                          </span>
                          {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-slate-100">
                          {subGroup.notes.map((note) => {
                            const isLiked = likedIds.has(note.id);
                            return (
                              <div
                                key={note.id}
                                className="p-4 lg:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/40 transition-colors"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-9 bg-slate-100 text-slate-500 rounded-lg flex items-center justify-center shrink-0">
                                    <FileText size={18} />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <p className="text-sm font-bold text-[#1E293B] truncate">
                                        {note.title}
                                      </p>
                                      {note.status === 'pending' && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-black uppercase">
                                          Pending Approval (Private)
                                        </span>
                                      )}
                                      {note.status === 'rejected' && (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-black uppercase">
                                          Rejected
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-400 uppercase mt-0.5">
                                      <span className="text-indigo-600">
                                        {note.branch?.toUpperCase() || 'ALL'}
                                      </span>
                                      {note.category && (
                                        <>
                                          <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                          <span
                                            className={
                                              note.category === 'Handwritten notes'
                                                ? 'px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200'
                                                : 'text-slate-600'
                                            }
                                          >
                                            {note.category}
                                          </span>
                                        </>
                                      )}
                                      {note.university && (
                                        <>
                                          <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                          <span>{note.university}</span>
                                        </>
                                      )}
                                      {note.fileName && (
                                        <>
                                          <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                          <span className="truncate max-w-[160px] lowercase font-medium">
                                            {note.fileName}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                    {/* Public Engagement Counts: Views, Likes, Downloads */}
                                    <div className="flex flex-wrap items-center gap-3.5 mt-1.5 text-[11px] font-bold text-slate-500">
                                      <span className="inline-flex items-center gap-1" title="Views">
                                        <Eye size={12} className="text-slate-400" /> {note.views || 0}
                                      </span>
                                      <span className="inline-flex items-center gap-1" title="Likes">
                                        <ThumbsUp size={12} className={isLiked ? 'text-indigo-600' : 'text-slate-400'} /> {note.likes || 0}
                                      </span>
                                      <span className="inline-flex items-center gap-1 text-blue-600" title="Downloads">
                                        <Download size={12} /> {note.downloads || 0}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void toggleLike(
                                        note.id,
                                        currentUserId,
                                        note as unknown as Record<string, unknown>
                                      )
                                    }
                                    className={`h-9 px-2.5 border rounded-xl flex items-center gap-1 text-xs font-bold cursor-pointer transition-all ${
                                      isLiked
                                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-600'
                                    }`}
                                    title={isLiked ? 'Unlike note' : 'Like note'}
                                  >
                                    <ThumbsUp size={13} />
                                    <span>{note.likes || 0}</span>
                                  </button>

                                  {showCopyLink && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const shareLink =
                                          typeof window !== 'undefined'
                                            ? `${window.location.origin}/dashboard/ai-tools/workspace?noteId=${note.id}`
                                            : note.id;
                                        handleCopy(note.id, shareLink);
                                      }}
                                      className="h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:text-indigo-600 flex items-center gap-1 cursor-pointer"
                                      title="Copy workspace note link"
                                    >
                                      {copiedId === note.id ? (
                                        <Check size={14} className="text-emerald-600" />
                                      ) : (
                                        <Copy size={14} />
                                      )}
                                      {copiedId === note.id ? 'Copied' : 'Link'}
                                    </button>
                                  )}

                                  {onBookmark && (
                                    <button
                                      type="button"
                                      onClick={() => onBookmark(note)}
                                      className="h-9 w-9 border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 cursor-pointer"
                                      title="Bookmark note"
                                    >
                                      <Bookmark size={14} />
                                    </button>
                                  )}

                                  {onOpenAI && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenAI(note)}
                                      className="h-9 px-3 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <Sparkles size={13} /> AI Study
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      void incrementDownload(
                                        note.id,
                                        currentUserId,
                                        note as unknown as Record<string, unknown>
                                      );
                                      void incrementView(note.id);
                                      void openProtectedNote(note.id, note.url);
                                    }}
                                    className={`h-9 px-3 border rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer ${
                                      downloadedIds.has(note.id)
                                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                                    }`}
                                    title={downloadedIds.has(note.id) ? 'Downloaded (saved in your library)' : 'Download note'}
                                  >
                                    <Download size={13} /> {downloadedIds.has(note.id) ? 'Downloaded' : 'Download'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      void incrementView(note.id);
                                      void openProtectedNote(note.id, note.url);
                                    }}
                                    className="h-9 px-3.5 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <ExternalLink size={13} /> Open
                                  </button>

                                  {onDelete && currentUserId && note.uploadedBy === currentUserId && (
                                    <button
                                      type="button"
                                      onClick={() => onDelete(note)}
                                      className="h-9 w-9 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl flex items-center justify-center cursor-pointer"
                                      title="Delete note"
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="py-16 text-center flex flex-col items-center gap-3 border-2 border-dashed border-slate-200 rounded-3xl bg-white">
          <FolderOpen size={32} className="text-slate-300" />
          <p className="text-sm font-bold text-slate-500">{emptyMessage}</p>
          {(searchQuery ||
            branchFilter !== 'all' ||
            semesterFilter !== 'all' ||
            categoryFilter !== 'all' ||
            universityFilter !== 'all' ||
            subjectFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('all');
                setSemesterFilter('all');
                setCategoryFilter('all');
                setUniversityFilter('all');
                setSubjectFilter('all');
              }}
              className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold cursor-pointer"
            >
              Reset all search &amp; filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
