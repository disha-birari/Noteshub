import { db } from './firebase';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  cacheFlashcardDecksOffline,
  getCachedFlashcardDecksOffline,
} from './offlineCache';

export type SM2Quality = 1 | 2 | 3 | 4 | 5;

export interface SM2Card {
  id: string;
  front: string;
  back: string;
  sourceExcerpt?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  dueAtMs: number;
  lastReviewedAtMs?: number;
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
 * Canonical SuperMemo-2 (SM-2) scheduling algorithm.
 * quality: 1 = Again, 3 = Hard, 4 = Good, 5 = Easy.
 */
export function reviewSM2Card(card: SM2Card, quality: SM2Quality, nowMs: number = Date.now()): SM2Card {
  const q = Math.min(5, Math.max(1, quality));
  let repetitions = card.repetitions || 0;
  let intervalDays = card.intervalDays || 0;
  let easeFactor = card.easeFactor || 2.5;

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

  easeFactor = Math.max(
    1.3,
    Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(3))
  );

  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    lastReviewedAtMs: nowMs,
    dueAtMs: nowMs + intervalDays * DAY_MS,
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
  quality: SM2Quality
): Promise<SM2Card[]> {
  const deckRef = doc(db, 'users', userId, 'flashcardDecks', deckId);
  const snap = await getDoc(deckRef);
  if (!snap.exists()) return [];

  const data = snap.data() as Partial<SM2Deck>;
  const updatedCards = (data.cards || []).map((c) =>
    c.id === cardId ? reviewSM2Card(c, quality) : c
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
