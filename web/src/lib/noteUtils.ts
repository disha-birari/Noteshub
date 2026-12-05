import { DEFAULT_CURRICULUM } from './curriculumData';
import { REAL_UNIVERSITIES } from './universities';
import { toast } from 'sonner';

export const ALLOWED_BRANCHES = ['all', 'cse', 'ee', 'me', 'civil', 'chemical'] as const;
export const ALLOWED_SEMESTERS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
export const ALLOWED_CATEGORIES = [
  'Lecture notes',
  'Handwritten notes',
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
  textHash?: string;
  visualHash?: string;
  description?: string;
  status?: 'pending' | 'published' | 'rejected';
  rejectionReason?: string;
  uploadedBy?: string;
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
  const cleaned = normalizeText(subject)
    .toLowerCase()
    .replace(/[^\w\s&+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
 * Strips PDF page headers, punctuation, and redundant whitespace to get canonical text for content comparison.
 */
export function normalizeExtractedText(text: string): string {
  return text
    .toLowerCase()
    .replace(/---\s*page\s*\d+\s*---/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes a SHA-256 hash of normalized PDF/OCR text content so re-saved or re-compressed PDFs
 * with identical text content are detected as duplicates.
 */
export async function computeTextHash(text?: string): Promise<string | undefined> {
  if (!text) return undefined;
  const normalized = normalizeExtractedText(text);
  if (normalized.length < 40) return undefined;

  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return undefined;
  }
  const encoded = new TextEncoder().encode(normalized);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildShingles(words: string[]): Set<string> {
  if (words.length < 5) return new Set(words);
  const shingles = new Set<string>();
  for (let i = 0; i <= words.length - 3; i++) {
    shingles.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return shingles;
}

/**
 * Computes Jaccard similarity (0..1) over 3-word shingles of normalized extracted text.
 */
export function computeTextSimilarity(textA?: string, textB?: string): number {
  if (!textA || !textB) return 0;
  const normA = normalizeExtractedText(textA);
  const normB = normalizeExtractedText(textB);
  if (normA.length < 60 || normB.length < 60) return 0;
  if (normA === normB) return 1;

  const setA = buildShingles(normA.split(' ').filter(Boolean));
  const setB = buildShingles(normB.split(' ').filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Computes a 64-bit grayscale difference hash (16-char hex) from a rendered 9x8 canvas.
 */
export function computeDHashFromCanvas(canvas: HTMLCanvasElement): string | undefined {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width < 9 || canvas.height < 8) return undefined;
  const imgData = ctx.getImageData(0, 0, 9, 8).data;
  const gray: number[] = [];
  let minGray = 255;
  let maxGray = 0;
  for (let i = 0; i < imgData.length; i += 4) {
    const lum = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
    gray.push(lum);
    if (lum < minGray) minGray = lum;
    if (lum > maxGray) maxGray = lum;
  }
  // Reject uniform/blank pages so distinct minimal PDFs never collide on an all-zero dHash
  if (maxGray - minGray < 8) return undefined;

  let bits = '';
  let onesCount = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const idx = row * 9 + col;
      const bit = gray[idx] > gray[idx + 1] ? '1' : '0';
      if (bit === '1') onesCount++;
      bits += bit;
    }
  }
  if (onesCount < 4 || onesCount > 60) return undefined;

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/**
 * Detects PDF files reliably even when OS/browser omits MIME type (e.g. empty file.type on Windows).
 */
export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

/**
 * Detects supported image files cleanly by MIME type or extension.
 */
export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  const lower = file.name.toLowerCase();
  return lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
}

/**
 * Computes a 64-bit visual difference hash for an image file (for scanned/handwritten image deduplication).
 */
export async function computeImageVisualHash(file: File): Promise<string | undefined> {
  if (typeof window === 'undefined' || !isImageFile(file)) return undefined;
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image for visual hash.'));
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 9;
      canvas.height = 8;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(img, 0, 0, 9, 8);
      return computeDHashFromCanvas(canvas);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return undefined;
  }
}

/**
 * Compares two 16-char hex 64-bit visual dHashes (true if Hamming distance <= 6 bits).
 */
export function areVisualHashesSimilar(hashA?: string, hashB?: string): boolean {
  if (!hashA || !hashB || hashA.length !== 16 || hashB.length !== 16) return false;
  if (hashA === hashB) return true;
  let diffBits = 0;
  for (let i = 0; i < 16; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    if (Number.isNaN(xor)) return false;
    diffBits += ((xor >> 3) & 1) + ((xor >> 2) & 1) + ((xor >> 1) & 1) + (xor & 1);
    if (diffBits > 6) return false;
  }
  return true;
}

/**
 * Fetches full extracted note text from `noteContents/{noteId}`, falling back to legacy `description`.
 */
export async function getNoteExtractedText(
  noteId: string,
  fallbackDescription?: string
): Promise<string> {
  const { db } = await import('./firebase');
  const { doc, getDoc } = await import('firebase/firestore');

  try {
    const contentSnap = await getDoc(doc(db, 'noteContents', noteId));
    if (contentSnap.exists()) {
      const text = (contentSnap.data() as { text?: string }).text;
      if (typeof text === 'string' && text.trim()) {
        return text;
      }
    }
  } catch {
    // Fall back to legacy note.description if noteContents is absent or unreadable
  }

  return fallbackDescription || '';
}

/**
 * Checks Cloud Firestore for duplicate notes using indexed hash queries (`contentHash`, `textHash`,
 * `visualHash`) plus a narrow `(semester, subjectKey)` scoped metadata/text/visual similarity check.
 */
export async function checkDuplicateNote(params: {
  branch: string;
  semester: string;
  subject: string;
  title: string;
  userId?: string;
  isAdmin?: boolean;
  contentHash?: string;
  textHash?: string;
  visualHash?: string;
  extractedText?: string;
  fileName?: string;
  fileSize?: number;
}): Promise<{ isDuplicate: boolean; reason?: string }> {
  const { db } = await import('./firebase');
  const { collection, doc, getDoc, getDocs, limit, query, where } = await import('firebase/firestore');
  type QueryConstraint = ReturnType<typeof where> | ReturnType<typeof limit>;

  const normBranch = params.branch.toLowerCase();
  const normSem = params.semester.toString();
  const normSubjectKey = normalizeSubjectKey(params.subject);
  const targetDupKey = buildNoteDuplicateKey(normBranch, normSem, params.subject, params.title);

  const runScopedQueries = async (constraints: QueryConstraint[]) => {
    const notesCol = collection(db, 'notes');
    if (params.isAdmin) {
      const snap = await getDocs(query(notesCol, ...constraints));
      return snap.docs;
    }
    const queries = [getDocs(query(notesCol, where('status', '==', 'published'), ...constraints))];
    if (params.userId) {
      queries.push(getDocs(query(notesCol, where('uploadedBy', '==', params.userId), ...constraints)));
    }
    const snapshots = await Promise.all(queries);
    const deduped = new Map<string, (typeof snapshots)[0]['docs'][0]>();
    snapshots.forEach((snap) => snap.docs.forEach((d) => deduped.set(d.id, d)));
    return Array.from(deduped.values());
  };

  const formatLabel = (existing: GroupableNote) =>
    `"${existing.title || 'Untitled'}" (Sem ${existing.semester?.toString() || '1'} · ${existing.subject || 'General'})`;

  // 1. Indexed exact hash queries (run in parallel, fetching at most 1 match per hash)
  const hashChecks: Promise<{ isDuplicate: boolean; reason?: string } | null>[] = [];

  if (params.contentHash) {
    hashChecks.push(
      runScopedQueries([where('contentHash', '==', params.contentHash), limit(1)]).then((docs) => {
        if (docs.length === 0) return null;
        const existing = docs[0].data() as GroupableNote;
        return {
          isDuplicate: true,
          reason: `Duplicate file detected: ${formatLabel(existing)} already uses this exact file.`,
        };
      })
    );
  }

  if (params.textHash) {
    hashChecks.push(
      runScopedQueries([where('textHash', '==', params.textHash), limit(1)]).then((docs) => {
        if (docs.length === 0) return null;
        const existing = docs[0].data() as GroupableNote;
        return {
          isDuplicate: true,
          reason: `Duplicate PDF content detected: ${formatLabel(existing)} already contains this exact document text.`,
        };
      })
    );
  }

  if (params.visualHash) {
    hashChecks.push(
      runScopedQueries([where('visualHash', '==', params.visualHash), limit(1)]).then((docs) => {
        if (docs.length === 0) return null;
        const existing = docs[0].data() as GroupableNote;
        return {
          isDuplicate: true,
          reason: `Duplicate handwritten/scanned page detected: ${formatLabel(existing)} already matches this visual page content.`,
        };
      })
    );
  }

  const hashMatches = await Promise.all(hashChecks);
  const firstHashHit = hashMatches.find((res) => res?.isDuplicate);
  if (firstHashHit) {
    return firstHashHit;
  }

  // 2. Scoped query restricted to matching semester + normalized subjectKey (never scans whole collection)
  const scopedDocs = await runScopedQueries([
    where('semester', '==', normSem),
    where('subjectKey', '==', normSubjectKey),
  ]);

  const textCompareCandidates: Array<{ id: string; existing: GroupableNote }> = [];

  for (const docSnap of scopedDocs) {
    const existing = docSnap.data() as GroupableNote;
    const existingBranch = (existing.branch || 'general').toLowerCase();
    const label = formatLabel(existing);

    if (params.visualHash && existing.visualHash && areVisualHashesSimilar(params.visualHash, existing.visualHash)) {
      return {
        isDuplicate: true,
        reason: `Duplicate handwritten/scanned page detected: ${label} already matches this visual page content.`,
      };
    }

    const branchOverlaps =
      existingBranch === normBranch || existingBranch === 'all' || normBranch === 'all';
    if (!branchOverlaps) continue;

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

    if (params.extractedText) {
      textCompareCandidates.push({ id: docSnap.id, existing });
    }
  }

  // 3. Fuzzy text similarity check only against up to 10 same-semester/same-subject candidates
  if (params.extractedText && textCompareCandidates.length > 0) {
    const limitedCandidates = textCompareCandidates.slice(0, 10);
    const texts = await Promise.all(
      limitedCandidates.map(async ({ id, existing }) => {
        if (existing.description) return existing.description;
        try {
          const snap = await getDoc(doc(db, 'noteContents', id));
          return snap.exists() ? ((snap.data() as { text?: string }).text || '') : '';
        } catch {
          return '';
        }
      })
    );

    for (let i = 0; i < limitedCandidates.length; i++) {
      const existingText = texts[i];
      if (!existingText) continue;
      const similarity = computeTextSimilarity(params.extractedText, existingText);
      if (similarity >= 0.8) {
        return {
          isDuplicate: true,
          reason: `Duplicate PDF content detected (${Math.round(similarity * 100)}% text overlap with ${formatLabel(limitedCandidates[i].existing)}).`,
        };
      }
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
            if (tb !== ta) return tb - ta;
            return (a.title || '').localeCompare(b.title || '', undefined, {
              numeric: true,
              sensitivity: 'base',
            });
          }),
        }))
        .sort((a, b) =>
          a.subjectLabel.localeCompare(b.subjectLabel, undefined, {
            numeric: true,
            sensitivity: 'base',
          })
        );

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
    toast.error('Invalid or insecure note URL.');
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a search token cleanly against a text field:
 * - Short tokens (1-2 chars) match at word boundaries only to prevent false positives (e.g. "me" matching "semester").
 * - Longer tokens (3+ chars) match substring cleanly.
 */
export function matchesTokenInText(fieldText: string | undefined, token: string): boolean {
  if (!fieldText || !token) return false;
  const hay = fieldText.toLowerCase();
  const tok = token.toLowerCase();
  if (tok.length <= 2) {
    const wordStart = new RegExp(`(?:^|[\\s_\\-/.,()&+])${escapeRegExp(tok)}`, 'i');
    return wordStart.test(hay);
  }
  return hay.includes(tok);
}

const BRANCH_SYNONYMS: Record<string, string[]> = {
  cse: ['cse', 'cs', 'it', 'computer science', 'computer engineering'],
  ee: ['ee', 'electrical', 'electrical engineering'],
  me: ['me', 'mech', 'mechanical', 'mechanical engineering'],
  civil: ['civil', 'ce', 'civil engineering'],
  chemical: ['chemical', 'che', 'ch', 'chemical engineering'],
  all: ['all', 'common'],
};

/**
 * Matches a note strictly against structured metadata (title, subject, category, university + aliases,
 * fileName, exact branch tokens, and explicit semester references) so unrelated notes never pollute results.
 */
export function matchesStructuredNoteSearch(note: GroupableNote, rawQuery: string): boolean {
  const cleanedQuery = rawQuery.trim().toLowerCase();
  if (!cleanedQuery) return true;

  const tokens = cleanedQuery.split(/\s+/).filter(Boolean);
  const noteBranch = (note.branch || '').toLowerCase();
  const noteSem = (note.semester?.toString() || '').toLowerCase();
  const noteUniversity = (note.university || '').toLowerCase();

  // Resolve curated university aliases (e.g., searching "sppu" matches "Savitribai Phule Pune University")
  const matchedUnivAliases: string[] = [];
  if (noteUniversity) {
    for (const u of REAL_UNIVERSITIES) {
      if (u.name.toLowerCase() === noteUniversity && u.aliases) {
        matchedUnivAliases.push(...u.aliases.map((a) => a.toLowerCase()));
      }
    }
  }

  const branchWords = BRANCH_SYNONYMS[noteBranch] || (noteBranch ? [noteBranch] : []);

  for (const tok of tokens) {
    // Handle explicit "sem3" / "semester3"
    const semMergedMatch = tok.match(/^sem(?:ester)?([1-8])$/);
    if (semMergedMatch) {
      if (noteSem !== semMergedMatch[1]) return false;
      continue;
    }

    // Handle "sem" / "semester" keyword paired with a digit token elsewhere in the query
    if ((tok === 'sem' || tok === 'semester') && tokens.some((t) => /^[1-8]$/.test(t))) {
      continue;
    }

    // Handle numeric token when query explicitly refers to semester
    if (/^[1-8]$/.test(tok) && tokens.some((t) => t === 'sem' || t === 'semester')) {
      if (noteSem === tok) continue;
      return false;
    }

    const inTitle = matchesTokenInText(note.title, tok);
    const inSubject = matchesTokenInText(note.subject, tok);
    const inCategory = matchesTokenInText(note.category, tok);
    const inUniv =
      matchesTokenInText(note.university, tok) ||
      matchedUnivAliases.some((alias) => matchesTokenInText(alias, tok));
    const inFile = matchesTokenInText(note.fileName, tok);
    const inBranch = branchWords.some((bw) => bw === tok || (tok.length >= 4 && bw.includes(tok)));

    if (!inTitle && !inSubject && !inCategory && !inUniv && !inFile && !inBranch) {
      return false;
    }
  }

  return true;
}

/**
 * Matches a curriculum subject strictly on its name and subject code (not generic unit boilerplate).
 */
export function matchesSubjectSearch(
  subject: { name: string; code?: string },
  rawQuery: string
): boolean {
  const cleanedQuery = rawQuery.trim().toLowerCase();
  if (!cleanedQuery) return true;
  const tokens = cleanedQuery.split(/\s+/).filter(Boolean);
  return tokens.every(
    (tok) => matchesTokenInText(subject.name, tok) || matchesTokenInText(subject.code, tok)
  );
}
