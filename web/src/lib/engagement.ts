import { db } from './firebase';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';

/**
 * Increments the view count for a note.
 */
export const incrementView = async (noteId: string) => {
  try {
    const noteRef = doc(db, 'notes', noteId);
    await updateDoc(noteRef, {
      views: increment(1),
    });
  } catch (error) {
    console.error('Error incrementing views:', error);
  }
};

export interface EngagedNoteSnapshot {
  id: string;
  title?: string;
  subject?: string;
  semester?: string;
  branch?: string;
  category?: string;
  university?: string;
  url?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  views?: number;
  likes?: number;
  downloads?: number;
  uploadedBy?: string;
  createdAt?: unknown;
  likedAt?: unknown;
  downloadedAt?: unknown;
}

const buildNoteSnapshot = (noteId: string, noteData?: Record<string, unknown>) => {
  if (!noteData) return { noteId };
  const snapshot: Record<string, unknown> = { noteId };
  const allowedKeys = [
    'title',
    'subject',
    'semester',
    'branch',
    'category',
    'university',
    'url',
    'fileName',
    'fileType',
    'fileSize',
    'uploadedBy',
  ];
  for (const key of allowedKeys) {
    if (noteData[key] !== undefined && noteData[key] !== null) {
      snapshot[key] = noteData[key];
    }
  }
  return snapshot;
};

/**
 * Increments the download count for a note and records it in the user's downloadedNotes library.
 */
export const incrementDownload = async (
  noteId: string,
  userId?: string,
  noteData?: Record<string, unknown>
) => {
  try {
    const noteRef = doc(db, 'notes', noteId);
    await updateDoc(noteRef, {
      downloads: increment(1),
    });

    if (userId) {
      const userDownloadRef = doc(db, 'users', userId, 'downloadedNotes', noteId);
      await setDoc(
        userDownloadRef,
        {
          ...buildNoteSnapshot(noteId, noteData),
          downloadedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    console.error('Error incrementing downloads:', error);
  }
};

/**
 * Atomically toggles a per-user like for a note inside a Firestore transaction
 * so rapid clicks cannot desync `users/{userId}/likedNotes/{noteId}` and `notes/{noteId}.likes`.
 */
export const toggleLike = async (
  noteId: string,
  userId?: string,
  noteData?: Record<string, unknown>
): Promise<boolean> => {
  try {
    const noteRef = doc(db, 'notes', noteId);

    if (!userId) {
      return await runTransaction(db, async (tx) => {
        const noteSnap = await tx.get(noteRef);
        if (!noteSnap.exists()) return false;
        const currentLikes = Number(noteSnap.data()?.likes || 0);
        tx.update(noteRef, { likes: currentLikes + 1 });
        return true;
      });
    }

    const userLikeRef = doc(db, 'users', userId, 'likedNotes', noteId);
    return await runTransaction(db, async (tx) => {
      const [likeSnap, noteSnap] = await Promise.all([tx.get(userLikeRef), tx.get(noteRef)]);

      if (likeSnap.exists()) {
        tx.delete(userLikeRef);
        if (noteSnap.exists()) {
          const currentLikes = Number(noteSnap.data()?.likes || 0);
          if (currentLikes > 0) {
            tx.update(noteRef, { likes: currentLikes - 1 });
          }
        }
        return false;
      }

      if (!noteSnap.exists()) {
        return false;
      }

      const currentLikes = Number(noteSnap.data()?.likes || 0);
      tx.set(userLikeRef, {
        ...buildNoteSnapshot(noteId, noteData),
        likedAt: serverTimestamp(),
      });
      tx.update(noteRef, { likes: currentLikes + 1 });
      return true;
    });
  } catch (error) {
    console.error('Error toggling like:', error);
    return false;
  }
};

/**
 * Subscribes to the set of note IDs liked by the given user.
 */
export const subscribeLikedNotes = (
  userId: string,
  onChange: (likedIds: Set<string>, likedItems?: EngagedNoteSnapshot[]) => void
) => {
  const likedCol = collection(db, 'users', userId, 'likedNotes');
  return onSnapshot(
    likedCol,
    (snapshot) => {
      const items: EngagedNoteSnapshot[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<EngagedNoteSnapshot, 'id'>),
      }));
      onChange(new Set(snapshot.docs.map((d) => d.id)), items);
    },
    (error) => {
      console.error('Error subscribing to liked notes:', error);
    }
  );
};

/**
 * Subscribes to the set & metadata of notes downloaded by the given user.
 */
export const subscribeDownloadedNotes = (
  userId: string,
  onChange: (downloadedIds: Set<string>, downloadedItems: EngagedNoteSnapshot[]) => void
) => {
  const downloadedCol = collection(db, 'users', userId, 'downloadedNotes');
  return onSnapshot(
    downloadedCol,
    (snapshot) => {
      const items: EngagedNoteSnapshot[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<EngagedNoteSnapshot, 'id'>),
      }));
      onChange(new Set(snapshot.docs.map((d) => d.id)), items);
    },
    (error) => {
      console.error('Error subscribing to downloaded notes:', error);
    }
  );
};

/**
 * Toggles a bookmark for a note using a slim snapshot (including `noteId`).
 */
export const toggleBookmark = async (
  userId: string,
  noteId: string,
  noteData: Record<string, unknown>
) => {
  try {
    const bookmarkRef = doc(db, 'users', userId, 'bookmarks', noteId);
    const docSnap = await getDoc(bookmarkRef);

    if (docSnap.exists()) {
      await runTransaction(db, async (tx) => {
        tx.delete(bookmarkRef);
      });
      return false;
    }

    await setDoc(bookmarkRef, {
      ...buildNoteSnapshot(noteId, noteData),
      bookmarkedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    console.error('Error toggling bookmark:', error);
    throw error;
  }
};

async function commitBatchedDeletes(refs: DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

/**
 * Cleans up caller and (when admin) collection-group bookmark, like, and download snapshots
 * referencing a deleted note.
 */
export async function cleanupDeletedNoteReferences(
  noteId: string,
  callerUid?: string,
  isAdmin?: boolean
): Promise<void> {
  const refsToDelete = new Map<string, DocumentReference>();

  if (callerUid) {
    for (const subcol of ['bookmarks', 'likedNotes', 'downloadedNotes'] as const) {
      const ref = doc(db, 'users', callerUid, subcol, noteId);
      refsToDelete.set(ref.path, ref);
    }
  }

  if (isAdmin) {
    await Promise.all(
      (['bookmarks', 'likedNotes', 'downloadedNotes'] as const).map(async (subcol) => {
        try {
          const snap = await getDocs(
            query(collectionGroup(db, subcol), where('noteId', '==', noteId))
          );
          snap.docs.forEach((d) => refsToDelete.set(d.ref.path, d.ref));
        } catch (err) {
          console.warn(`Non-blocking cleanup skipped for ${subcol}:`, err);
        }
      })
    );
  }

  if (refsToDelete.size > 0) {
    await commitBatchedDeletes(Array.from(refsToDelete.values())).catch((err) =>
      console.warn('Non-blocking stale reference batch cleanup failed:', err)
    );
  }
}

/**
 * Verifies a list of note IDs against `notes/{noteId}` and deletes stale bookmark, like,
 * and download entries from `users/{userId}` when the underlying note no longer exists.
 */
export async function pruneMissingNoteReferences(
  userId: string,
  candidateIds: string[]
): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(candidateIds.filter(Boolean)));
  const missingIds = new Set<string>();
  if (uniqueIds.length === 0) return missingIds;

  await Promise.all(
    uniqueIds.map(async (noteId) => {
      try {
        const snap = await getDoc(doc(db, 'notes', noteId));
        if (!snap.exists()) {
          missingIds.add(noteId);
        }
      } catch {
        // Leave intact on transient/offline/permission ambiguity
      }
    })
  );

  if (missingIds.size > 0) {
    const refs: DocumentReference[] = [];
    missingIds.forEach((noteId) => {
      refs.push(
        doc(db, 'users', userId, 'bookmarks', noteId),
        doc(db, 'users', userId, 'likedNotes', noteId),
        doc(db, 'users', userId, 'downloadedNotes', noteId)
      );
    });
    await commitBatchedDeletes(refs).catch((err) =>
      console.warn('Non-blocking prune of stale note references failed:', err)
    );
  }

  return missingIds;
}
