import { db } from './firebase';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { generateAI } from './aiClient';
import { searchUserNoteVectors } from './voiceAndVector';
import { sanitizePlanDocId } from './studyPlanUtils';
import {
  cacheCheatSheetOffline,
  getCachedCheatSheetOffline,
} from './offlineCache';

export interface MistakeLogEntry {
  id?: string;
  subject: string;
  subjectKey: string;
  topic?: string;
  question: string;
  chosenAnswer: string;
  correctAnswer: string;
  rationale?: string;
  source?: 'quiz' | 'mock-exam';
  createdAt?: unknown;
}

export interface ViewerHighlightEntry {
  id?: string;
  subject: string;
  subjectKey: string;
  noteId?: string;
  noteTitle?: string;
  snippet: string;
  explanation?: string;
  createdAt?: unknown;
}

export interface CheatSheetFormula {
  name: string;
  expression: string;
  whenToUse: string;
}

export interface CheatSheetMistake {
  trap: string;
  fix: string;
}

export interface ExamCheatSheet {
  id: string;
  subject: string;
  subjectKey: string;
  formulas: CheatSheetFormula[];
  topMistakes: CheatSheetMistake[];
  keyDefinitions: string[];
  examChecklist: string[];
  mistakeCountUsed: number;
  highlightCountUsed: number;
  vectorChunkCountUsed: number;
  updatedAt: string;
}

export async function logQuizMistakes(
  userId: string,
  subject: string,
  entries: Omit<MistakeLogEntry, 'id' | 'subject' | 'subjectKey' | 'createdAt'>[]
): Promise<void> {
  if (!userId || !subject.trim() || entries.length === 0) return;
  const subjectKey = sanitizePlanDocId(subject);
  const colRef = collection(db, 'users', userId, 'mistakeLog');

  await Promise.all(
    entries.slice(0, 12).map((entry) =>
      addDoc(colRef, {
        subject: subject.trim(),
        subjectKey,
        topic: (entry.topic || '').slice(0, 120),
        question: entry.question.slice(0, 400),
        chosenAnswer: entry.chosenAnswer.slice(0, 200),
        correctAnswer: entry.correctAnswer.slice(0, 200),
        rationale: (entry.rationale || '').slice(0, 400),
        source: entry.source || 'quiz',
        createdAt: serverTimestamp(),
      }).catch((err) => {
        console.warn('Could not log quiz mistake:', err);
      })
    )
  );
}

export async function saveViewerHighlight(
  userId: string,
  params: {
    subject: string;
    noteId?: string;
    noteTitle?: string;
    snippet: string;
    explanation?: string;
  }
): Promise<void> {
  if (!userId || !params.snippet.trim()) return;
  const cleanSubject = params.subject.trim() || 'General';
  await addDoc(collection(db, 'users', userId, 'viewerHighlights'), {
    subject: cleanSubject,
    subjectKey: sanitizePlanDocId(cleanSubject),
    ...(params.noteId ? { noteId: params.noteId } : {}),
    ...(params.noteTitle ? { noteTitle: params.noteTitle.slice(0, 150) } : {}),
    snippet: params.snippet.trim().slice(0, 800),
    ...(params.explanation ? { explanation: params.explanation.trim().slice(0, 1200) } : {}),
    createdAt: serverTimestamp(),
  });
}

function normalizeCheatSheet(
  id: string,
  subject: string,
  raw: unknown,
  counts: { mistakes: number; highlights: number; vectors: number }
): ExamCheatSheet {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const formulas = Array.isArray(data.formulas)
    ? data.formulas
        .map((f) => {
          const item = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
          return {
            name: String(item.name || '').trim(),
            expression: String(item.expression || '').trim(),
            whenToUse: String(item.whenToUse || '').trim(),
          };
        })
        .filter((f) => f.name || f.expression)
        .slice(0, 12)
    : [];

  const topMistakes = Array.isArray(data.topMistakes)
    ? data.topMistakes
        .map((m) => {
          const item = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
          return {
            trap: String(item.trap || '').trim(),
            fix: String(item.fix || '').trim(),
          };
        })
        .filter((m) => m.trap && m.fix)
        .slice(0, 8)
    : [];

  const keyDefinitions = Array.isArray(data.keyDefinitions)
    ? data.keyDefinitions.map((d) => String(d ?? '').trim()).filter(Boolean).slice(0, 10)
    : [];

  const examChecklist = Array.isArray(data.examChecklist)
    ? data.examChecklist.map((c) => String(c ?? '').trim()).filter(Boolean).slice(0, 6)
    : [];

  return {
    id,
    subject,
    subjectKey: id,
    formulas,
    topMistakes,
    keyDefinitions,
    examChecklist,
    mistakeCountUsed: counts.mistakes,
    highlightCountUsed: counts.highlights,
    vectorChunkCountUsed: counts.vectors,
    updatedAt: new Date().toISOString(),
  };
}

export async function loadCheatSheet(
  userId: string,
  subject: string
): Promise<ExamCheatSheet | null> {
  const sheetId = sanitizePlanDocId(subject);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return getCachedCheatSheetOffline<ExamCheatSheet>(userId, sheetId);
  }
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'cheatSheets', sheetId));
    if (snap.exists()) {
      const sheet = snap.data() as ExamCheatSheet;
      await cacheCheatSheetOffline(userId, sheetId, sheet);
      return sheet;
    }
  } catch (err) {
    console.warn('Could not load cheat-sheet from Firestore, trying offline cache:', err);
  }
  return getCachedCheatSheetOffline<ExamCheatSheet>(userId, sheetId);
}

export async function buildExamCheatSheet(params: {
  userId: string;
  subject: string;
  branch?: string;
  semester?: string;
  fallbackText?: string;
}): Promise<ExamCheatSheet> {
  const { userId, subject, branch = 'cse', semester = '1', fallbackText = '' } = params;
  const cleanSubject = subject.trim();
  const sheetId = sanitizePlanDocId(cleanSubject);

  const [mistakeSnap, highlightSnap, vectorMatches] = await Promise.all([
    getDocs(
      query(
        collection(db, 'users', userId, 'mistakeLog'),
        where('subjectKey', '==', sheetId)
      )
    ).catch(() => null),
    getDocs(
      query(
        collection(db, 'users', userId, 'viewerHighlights'),
        where('subjectKey', '==', sheetId)
      )
    ).catch(() => null),
    searchUserNoteVectors(userId, `${cleanSubject} formulas rules theorems definitions`, 8).catch(
      () => []
    ),
  ]);

  const seenQuestions = new Set<string>();
  const mistakes: MistakeLogEntry[] = [];
  mistakeSnap?.docs.forEach((d) => {
    const data = d.data() as MistakeLogEntry;
    const key = (data.topic || data.question || '').trim().toLowerCase();
    if (key && !seenQuestions.has(key)) {
      seenQuestions.add(key);
      mistakes.push(data);
    }
  });

  const highlights: ViewerHighlightEntry[] = [];
  highlightSnap?.docs.forEach((d) => {
    highlights.push(d.data() as ViewerHighlightEntry);
  });

  const sections: string[] = [];
  if (mistakes.length > 0) {
    sections.push(
      'STUDENT QUIZ & MOCK EXAM MISTAKES:\n' +
        mistakes
          .slice(0, 12)
          .map(
            (m, i) =>
              `${i + 1}. [${m.topic || cleanSubject}] Q: ${m.question} | Student chose: "${m.chosenAnswer}" | Correct: "${m.correctAnswer}"${m.rationale ? ` | Why: ${m.rationale}` : ''}`
          )
          .join('\n')
    );
  }

  if (highlights.length > 0) {
    sections.push(
      'STUDENT VIEWER HIGHLIGHTS & EXPLANATIONS:\n' +
        highlights
          .slice(0, 10)
          .map(
            (h, i) =>
              `${i + 1}. "${h.snippet}"${h.explanation ? ` -> Note: ${h.explanation}` : ''}`
          )
          .join('\n')
    );
  }

  if (vectorMatches.length > 0) {
    sections.push(
      'NOTE LIBRARY FORMULAS & KEY CHUNKS:\n' +
        vectorMatches
          .map((v, i) => `${i + 1}. (${v.title}) ${v.text.slice(0, 500)}`)
          .join('\n')
    );
  }

  if (sections.length === 0 && fallbackText.trim()) {
    sections.push(`FALLBACK SUBJECT MATERIAL:\n${fallbackText.slice(0, 5000)}`);
  }

  if (sections.length === 0) {
    sections.push(
      `No prior mistakes or highlights recorded yet. Generate the most essential university exam formulas, traps, definitions, and checklist for "${cleanSubject}".`
    );
  }

  const aiResult = await generateAI({
    type: 'cheat-sheet',
    subject: cleanSubject,
    branch,
    semester,
    text: sections.join('\n\n'),
  });

  const sheet = normalizeCheatSheet(sheetId, cleanSubject, aiResult, {
    mistakes: mistakes.length,
    highlights: highlights.length,
    vectors: vectorMatches.length,
  });

  await setDoc(doc(db, 'users', userId, 'cheatSheets', sheetId), sheet, { merge: true });
  await cacheCheatSheetOffline(userId, sheetId, sheet);
  return sheet;
}
