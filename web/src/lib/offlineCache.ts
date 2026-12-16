const DB_NAME = 'noteshub_offline_v1';
const DB_VERSION = 2;

type OfflineStoreName = 'savedNotes' | 'flashcardDecks' | 'cheatSheets';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('savedNotes')) {
        db.createObjectStore('savedNotes');
      }
      if (!db.objectStoreNames.contains('flashcardDecks')) {
        db.createObjectStore('flashcardDecks');
      }
      if (!db.objectStoreNames.contains('cheatSheets')) {
        db.createObjectStore('cheatSheets');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function idbSet(storeName: OfflineStoreName, key: string, value: unknown): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-blocking in private browsing / SSR
  }
}

async function idbGet<T>(storeName: OfflineStoreName, key: string): Promise<T | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function cacheSavedNotesOffline<T>(userId: string, notes: T[]): Promise<void> {
  await idbSet('savedNotes', userId, notes);
}

export async function getCachedSavedNotesOffline<T>(userId: string): Promise<T[] | null> {
  return idbGet<T[]>('savedNotes', userId);
}

export async function cacheFlashcardDecksOffline<T>(userId: string, decks: T[]): Promise<void> {
  await idbSet('flashcardDecks', userId, decks);
}

export async function getCachedFlashcardDecksOffline<T>(userId: string): Promise<T[] | null> {
  return idbGet<T[]>('flashcardDecks', userId);
}

export async function cacheCheatSheetOffline<T>(userId: string, sheetId: string, sheet: T): Promise<void> {
  await idbSet('cheatSheets', `${userId}:${sheetId}`, sheet);
}

export async function getCachedCheatSheetOffline<T>(userId: string, sheetId: string): Promise<T | null> {
  return idbGet<T>('cheatSheets', `${userId}:${sheetId}`);
}
