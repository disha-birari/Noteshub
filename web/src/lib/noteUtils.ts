import { DEFAULT_CURRICULUM } from './curriculumData';

export const ALLOWED_BRANCHES = ['all', 'cse', 'ee', 'me', 'civil', 'chemical'] as const;
export const ALLOWED_SEMESTERS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
export const ALLOWED_CATEGORIES = [
  'Lecture notes',
  'Tutorial work',
  'Question bank / PYQs',
  'Lab manual',
  'Summary / Cheatsheet',
  'Assignment',
] as const;
export const MAX_NOTE_SIZE_BYTES = 25 * 1024 * 1024; // 25MB

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export interface GroupableNote {
  id: string;
  title?: string;
  subject?: string;
  subjectKey?: string;
  branch?: string;
  semester?: string;
  university?: string;
  category?: string;
  url?: string;
  fileName?: string;
  fileSize?: number;
  filePath?: string;
  contentHash?: string;
  views?: number;
  likes?: number;
  downloads?: number;
  createdAt?: { seconds?: number } | string;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface SubjectNoteGroup<T extends GroupableNote> {
  subjectKey: string;
  subjectLabel: string;
  notes: T[];
}

export interface SemesterSubjectGroup<T extends GroupableNote> {
  semester: string;
  subjects: SubjectNoteGroup<T>[];
  totalNotes: number;
}

/**
 * Trims and collapses repeated whitespace in user-entered text.
 */
export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/**
 * Produces a canonical lowercase key for grouping/matching subjects consistently.
 */
export function normalizeSubjectKey(subject: string): string {
  const cleaned = normalizeText(subject).toLowerCase();
  return cleaned || 'general';
}

/**
 * Formats subject labels consistently while preserving acronyms/capitalization.
 */
export function formatSubjectLabel(subject: string): string {
  const cleaned = normalizeText(subject);
  if (!cleaned) return 'General';
  if (cleaned === cleaned.toLowerCase()) {
    return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return cleaned;
}

/**
 * Builds a deterministic duplicate key for (branch, semester, subject, title).
 */
export function buildNoteDuplicateKey(
  branch: string,
  semester: string,
  subject: string,
  title: string
): string {
  return [
    normalizeText(branch).toLowerCase() || 'all',
    normalizeText(semester) || '1',
    normalizeSubjectKey(subject),
    normalizeText(title).toLowerCase(),
  ].join('|');
}

/**
 * Validates file type, size, branch, semester, title, and subject constraints before upload.
 */
export function validateNoteUploadInput(input: {
  file: File;
  title: string;
  subject: string;
  branch: string;
  semester: string;
  university?: string;
  category?: string;
}): {
  title: string;
  subject: string;
  branch: string;
  semester: string;
  university?: string;
  category: string;
  fileExt: string;
  mimeType: string;
} {
  const { file } = input;
  if (!file) {
    throw new Error('No file selected.');
  }
  if (file.size <= 0) {
    throw new Error('The selected file is empty (0 bytes). Please choose a valid PDF or image.');
  }
  if (file.size > MAX_NOTE_SIZE_BYTES) {
    throw new Error('File size exceeds the 25MB limit.');
  }

  const fileExt = file.name.split('.').pop()?.toLowerCase() || '';
  const mappedMime = EXTENSION_MIME_MAP[fileExt];
  if (!mappedMime) {
    throw new Error('Invalid file extension. Allowed extensions are: .pdf, .png, .jpg, .jpeg');
  }

  const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
  if (file.type && !allowedMimes.includes(file.type)) {
    throw new Error('Invalid file type. Only PDF documents and PNG/JPEG images are allowed.');
  }

  const title = normalizeText(input.title);
  if (title.length < 2 || title.length > 150) {
    throw new Error('Note title must be between 2 and 150 characters.');
  }

  const subject = formatSubjectLabel(input.subject);
  if (subject.length < 2 || subject.length > 100) {
    throw new Error('Subject name must be between 2 and 100 characters.');
  }

  const branch = normalizeText(input.branch).toLowerCase() || 'all';
  if (!ALLOWED_BRANCHES.includes(branch as (typeof ALLOWED_BRANCHES)[number])) {
    throw new Error('Please select a valid course/branch.');
  }

  const semester = normalizeText(input.semester);
  if (!ALLOWED_SEMESTERS.includes(semester as (typeof ALLOWED_SEMESTERS)[number])) {
    throw new Error('Please select a valid semester (1 to 8).');
  }

  const university = input.university ? normalizeText(input.university) : undefined;
  if (university && university.length > 150) {
    throw new Error('University name must be 150 characters or fewer.');
  }

  const category = normalizeText(input.category || 'Lecture notes');
  if (!category || category.length > 80) {
    throw new Error('Please select a valid document category.');
  }

  return {
    title,
    subject,
    branch,
    semester,
    university,
    category,
    fileExt,
    mimeType: file.type || mappedMime,
  };
}

/**
 * Computes a SHA-256 content digest for duplicate file detection across renames.
 */
export async function computeFileHash(file: File): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return `${file.name}:${file.size}:${file.lastModified}`;
  }
  const buffer = await file.arrayBuffer();
  const digest = await window.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Checks Cloud Firestore for duplicate notes in the same semester/branch/subject or identical file hash.
 */
export async function checkDuplicateNote(params: {
  branch: string;
  semester: string;
  subject: string;
  title: string;
  contentHash?: string;
  fileName?: string;
  fileSize?: number;
}): Promise<{ isDuplicate: boolean; reason?: string }> {
  const { db } = await import('./firebase');
  const { collection, getDocs, query, where } = await import('firebase/firestore');

  const normBranch = params.branch.toLowerCase();
  const normSem = params.semester.toString();
  const normSubjectKey = normalizeSubjectKey(params.subject);
  const targetDupKey = buildNoteDuplicateKey(normBranch, normSem, params.subject, params.title);

  // Query notes in this semester (bounded per semester) to detect exact content, title, or file duplicates
  const semQuery = query(collection(db, 'notes'), where('semester', '==', normSem));
  const snapshot = await getDocs(semQuery);

  for (const docSnap of snapshot.docs) {
    const existing = docSnap.data() as GroupableNote;
    const existingBranch = (existing.branch || 'general').toLowerCase();
    const branchOverlaps =
      existingBranch === normBranch || existingBranch === 'all' || normBranch === 'all';

    if (!branchOverlaps) continue;

    const existingSubjectKey = normalizeSubjectKey(existing.subject || existing.subjectKey || '');

    if (params.contentHash && existing.contentHash && existing.contentHash === params.contentHash) {
      return {
        isDuplicate: true,
        reason: `Duplicate file detected: "${existing.title || 'Untitled'}" in Sem ${normSem} (${existing.subject || 'General'}) already uses this exact file.`,
      };
    }

    const existingDupKey = buildNoteDuplicateKey(
      existingBranch,
      normSem,
      existing.subject || '',
      existing.title || ''
    );
    if (existingDupKey === targetDupKey) {
      return {
        isDuplicate: true,
        reason: `Duplicate note title: "${existing.title}" already exists under ${existing.subject || params.subject} in Semester ${normSem}.`,
      };
    }

    if (
      existingSubjectKey === normSubjectKey &&
      params.fileName &&
      params.fileSize &&
      existing.fileName === params.fileName &&
      existing.fileSize === params.fileSize
    ) {
      return {
        isDuplicate: true,
        reason: `Duplicate file "${params.fileName}" already exists under ${existing.subject || params.subject} in Semester ${normSem}.`,
      };
    }
  }

  return { isDuplicate: false };
}

/**
 * Groups notes strictly by Semester (1..8) and then by normalized Subject inside each semester.
 */
export function groupNotesBySemesterAndSubject<T extends GroupableNote>(
  notes: T[]
): SemesterSubjectGroup<T>[] {
  const semMap = new Map<string, Map<string, { label: string; notes: T[] }>>();

  for (const note of notes) {
    const sem = note.semester?.toString().trim() || '1';
    const subjectLabel = formatSubjectLabel(note.subject || 'General');
    const subjectKey = normalizeSubjectKey(subjectLabel);

    if (!semMap.has(sem)) {
      semMap.set(sem, new Map());
    }
    const subjectMap = semMap.get(sem)!;

    if (!subjectMap.has(subjectKey)) {
      subjectMap.set(subjectKey, { label: subjectLabel, notes: [] });
    }
    subjectMap.get(subjectKey)!.notes.push(note);
  }

  return Array.from(semMap.entries())
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([semester, subjectMap]) => {
      const subjects = Array.from(subjectMap.entries())
        .map(([subjectKey, group]) => ({
          subjectKey,
          subjectLabel: group.label,
          notes: [...group.notes].sort((a, b) => {
            const ta = typeof a.createdAt === 'object' && a.createdAt?.seconds ? a.createdAt.seconds : 0;
            const tb = typeof b.createdAt === 'object' && b.createdAt?.seconds ? b.createdAt.seconds : 0;
            return tb - ta;
          }),
        }))
        .sort((a, b) => a.subjectLabel.localeCompare(b.subjectLabel));

      const totalNotes = subjects.reduce((sum, s) => sum + s.notes.length, 0);
      return { semester, subjects, totalNotes };
    });
}

/**
 * Returns curriculum subject suggestions for a branch + semester (including 'all' branches).
 */
export function getCurriculumSubjectSuggestions(branch: string, semester: string): string[] {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const names = new Set<string>();

  if (normBranch === 'all') {
    Object.values(DEFAULT_CURRICULUM).forEach((branchData) => {
      (branchData[normSem] || []).forEach((s) => names.add(s.name));
    });
  } else {
    const branchData = DEFAULT_CURRICULUM[normBranch];
    if (branchData && branchData[normSem]) {
      branchData[normSem].forEach((s) => names.add(s.name));
    }
  }

  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * Safely opens an external HTTP(S) URL in a new tab with noopener,noreferrer.
 */
export function openSafeExternalUrl(url?: string): void {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    alert('Invalid or insecure note URL.');
  }
}
