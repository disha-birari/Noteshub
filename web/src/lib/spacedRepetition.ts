import { db } from './firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  cacheFlashcardDecksOffline,
  getCachedFlashcardDecksOffline,
} from './offlineCache';
import { getLocalDaysRemaining, sanitizePlanDocId } from './studyPlanUtils';

export type SM2Quality = 1 | 2 | 3 | 4 | 5;

export interface SM2Card {
  id: string;
  front: string;
  back: string;
  sourceExcerpt?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapseCount?: number;
  dueAtMs: number;
  lastReviewedAtMs?: number;
}

export interface ExamScheduleRef {
  id?: string;
  subject?: string;
  subjectName?: string;
  examDate?: string;
}

export interface SM2Deck {
  id: string;
  title: string;
  subject: string;
  noteId?: string;
  cards: SM2Card[];
  updatedAt?: unknown;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function createSM2Card(
  front: string,
  back: string,
  sourceExcerpt?: string,
  id?: string
): SM2Card {
  const cleanFront = front.trim();
  const cleanBack = back.trim();
  const deterministicId =
    id ||
    `card_${cleanFront
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 32)}_${Date.now().toString(36)}`;

  return {
    id: deterministicId,
    front: cleanFront,
    back: cleanBack,
    ...(sourceExcerpt ? { sourceExcerpt: sourceExcerpt.slice(0, 500) } : {}),
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    dueAtMs: Date.now(),
  };
}

/**
 * Finds the nearest upcoming (non-expired) exam for a given deck subject from studyPlans.
 */
export function getNearestExamForSubject(
  subject: string,
  studyPlans: ExamScheduleRef[]
): { examDate: string; daysUntilExam: number } | null {
  const targetSlug = sanitizePlanDocId(subject || '');
  if (!targetSlug || targetSlug === 'study_plan') return null;

  let best: { examDate: string; daysUntilExam: number } | null = null;
  for (const plan of studyPlans) {
    const planSubject = String(plan.subject || plan.subjectName || '');
    const planSlug = sanitizePlanDocId(planSubject);
    const matches =
      planSlug === targetSlug ||
      planSlug.includes(targetSlug) ||
      targetSlug.includes(planSlug);
    if (!matches || !plan.examDate) continue;

    const days = getLocalDaysRemaining(plan.examDate);
    if (days === null || days < 0) continue;
    if (!best || days < best.daysUntilExam) {
      best = { examDate: plan.examDate, daysUntilExam: days };
    }
  }
  return best;
}

export function getExamPriorityScore(card: SM2Card, daysUntilExam?: number | null): number {
  const easePenalty = Math.max(0, 3.0 - (card.easeFactor || 2.5)) * 2;
  const lapses = card.lapseCount || 0;
  const urgencyBonus =
    typeof daysUntilExam === 'number' && daysUntilExam >= 0 && daysUntilExam <= 3
      ? 4 - daysUntilExam
      : 0;
  return easePenalty + lapses + urgencyBonus;
}

/**
 * Exam-aware SuperMemo-2 (SM-2) scheduling algorithm.
 * When `daysUntilExam >= 0`, clamps intervals to peak 2 days before the paper
 * so cards resurface in the 48-hour pre-exam window.
 */
export function reviewSM2Card(
  card: SM2Card,
  quality: SM2Quality,
  nowMs: number = Date.now(),
  daysUntilExam?: number | null
): SM2Card {
  const q = Math.min(5, Math.max(1, quality));
  let repetitions = card.repetitions || 0;
  let intervalDays = card.intervalDays || 0;
  let easeFactor = card.easeFactor || 2.5;
  const lapseCount = (card.lapseCount || 0) + (q < 3 ? 1 : 0);

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));
    }
    repetitions += 1;
  }

  if (typeof daysUntilExam === 'number' && daysUntilExam >= 0) {
    const maxIntervalDays = Math.max(1, daysUntilExam - 2);
    intervalDays = Math.min(intervalDays, maxIntervalDays);
  }

  easeFactor = Math.max(
    1.3,
    Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(3))
  );

  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    lapseCount,
    lastReviewedAtMs: nowMs,
    dueAtMs: nowMs + intervalDays * DAY_MS,
  };
}

export function getDueCards(
  deck: SM2Deck,
  nowMs: number = Date.now(),
  daysUntilExam?: number | null
): SM2Card[] {
  const due = (deck.cards || []).filter((c) => (c.dueAtMs || 0) <= nowMs);
  if (typeof daysUntilExam === 'number' && daysUntilExam >= 0 && daysUntilExam <= 3) {
    return [...due].sort(
      (a, b) => getExamPriorityScore(b, daysUntilExam) - getExamPriorityScore(a, daysUntilExam)
    );
  }
  return due;
}

export function getDeckExamPeakInfo(
  deck: SM2Deck,
  studyPlans: ExamScheduleRef[],
  nowMs: number = Date.now()
) {
  const nearest = getNearestExamForSubject(deck.subject, studyPlans);
  const cards = deck.cards || [];
  const highRiskCount = cards.filter(
    (c) =>
      (c.easeFactor || 2.5) < 2.2 ||
      (c.lapseCount || 0) > 0 ||
      (c.dueAtMs || 0) <= nowMs + 2 * DAY_MS
  ).length;
  const dueCount = cards.filter((c) => (c.dueAtMs || 0) <= nowMs).length;

  return {
    examDate: nearest?.examDate ?? null,
    daysUntilExam: nearest?.daysUntilExam ?? null,
    highRiskCount,
    dueCount,
  };
}

export function getDeckDueStats(deck: SM2Deck, nowMs: number = Date.now()) {
  const cards = deck.cards || [];
  let dueNow = 0;
  let masteredCount = 0;
  let earliestFutureDue = Number.POSITIVE_INFINITY;

  for (const c of cards) {
    if ((c.dueAtMs || 0) <= nowMs) {
      dueNow += 1;
    } else if (c.dueAtMs < earliestFutureDue) {
      earliestFutureDue = c.dueAtMs;
    }
    if ((c.repetitions || 0) >= 2 && (c.intervalDays || 0) >= 6) {
      masteredCount += 1;
    }
  }

  const nextDueInDays =
    earliestFutureDue < Number.POSITIVE_INFINITY
      ? Math.max(1, Math.ceil((earliestFutureDue - nowMs) / DAY_MS))
      : null;

  return {
    total: cards.length,
    dueNow,
    masteredCount,
    nextDueInDays,
  };
}

export async function upsertSM2CardsInDeck(
  userId: string,
  deckId: string,
  meta: { title: string; subject: string; noteId?: string },
  incomingCards: SM2Card[]
): Promise<SM2Deck> {
  const deckRef = doc(db, 'users', userId, 'flashcardDecks', deckId);
  const snap = await getDoc(deckRef);
  const existingCards: SM2Card[] = snap.exists()
    ? ((snap.data() as Partial<SM2Deck>).cards || [])
    : [];

  const mergedMap = new Map<string, SM2Card>();
  existingCards.forEach((c) => mergedMap.set(c.front.trim().toLowerCase(), c));
  incomingCards.forEach((c) => {
    const key = c.front.trim().toLowerCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, c);
    }
  });

  const mergedCards = Array.from(mergedMap.values());
  const nextDeck: SM2Deck = {
    id: deckId,
    title: meta.title,
    subject: meta.subject,
    ...(meta.noteId ? { noteId: meta.noteId } : {}),
    cards: mergedCards,
  };

  await setDoc(
    deckRef,
    {
      ...nextDeck,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return nextDeck;
}

export async function saveDeckCardReview(
  userId: string,
  deckId: string,
  cardId: string,
  quality: SM2Quality,
  daysUntilExam?: number | null
): Promise<SM2Card[]> {
  const deckRef = doc(db, 'users', userId, 'flashcardDecks', deckId);
  const snap = await getDoc(deckRef);
  if (!snap.exists()) return [];

  const data = snap.data() as Partial<SM2Deck>;
  let resolvedDaysUntilExam = daysUntilExam;
  if (resolvedDaysUntilExam === undefined && data.subject) {
    try {
      const plansSnap = await getDocs(collection(db, 'users', userId, 'studyPlans'));
      const plans = plansSnap.docs.map((d) => d.data() as ExamScheduleRef);
      resolvedDaysUntilExam = getNearestExamForSubject(data.subject, plans)?.daysUntilExam ?? null;
    } catch {
      resolvedDaysUntilExam = null;
    }
  }

  const nowMs = Date.now();
  const updatedCards = (data.cards || []).map((c) =>
    c.id === cardId ? reviewSM2Card(c, quality, nowMs, resolvedDaysUntilExam) : c
  );

  await setDoc(
    deckRef,
    {
      cards: updatedCards,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return updatedCards;
}

export function subscribeUserFlashcardDecks(
  userId: string,
  onChange: (decks: SM2Deck[]) => void
) {
  void getCachedFlashcardDecksOffline<SM2Deck>(userId).then((cached) => {
    if (cached && cached.length > 0 && typeof navigator !== 'undefined' && !navigator.onLine) {
      onChange(cached);
    }
  });

  return onSnapshot(
    collection(db, 'users', userId, 'flashcardDecks'),
    (snap) => {
      const decks = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SM2Deck, 'id'>),
      }));
      void cacheFlashcardDecksOffline(userId, decks);
      onChange(decks);
    },
    (err) => {
      console.warn('Could not subscribe to SM-2 flashcard decks:', err);
      void getCachedFlashcardDecksOffline<SM2Deck>(userId).then((cached) => {
        if (cached) onChange(cached);
      });
    }
  );
}
