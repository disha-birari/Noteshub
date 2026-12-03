import { db } from './firebase';
import {
  doc,
  updateDoc,
  increment,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';

/**
 * Increments the view count for a note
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
    'description',
  ];
  for (const key of allowedKeys) {
    if (noteData[key] !== undefined && noteData[key] !== null) {
      snapshot[key] = noteData[key];
    }
  }
  return snapshot;
};

/**
 * Increments the download count for a note and records it in the user's downloadedNotes library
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
 * Toggles a per-user like for a note (tracks liked state & metadata in users/{userId}/likedNotes/{noteId}).
 * Returns true if liked, false if unliked.
 */
export const toggleLike = async (
  noteId: string,
  userId?: string,
  noteData?: Record<string, unknown>
): Promise<boolean> => {
  try {
    const noteRef = doc(db, 'notes', noteId);

    if (!userId) {
      await updateDoc(noteRef, { likes: increment(1) });
      return true;
    }

    const userLikeRef = doc(db, 'users', userId, 'likedNotes', noteId);
    const [likeSnap, noteSnap] = await Promise.all([getDoc(userLikeRef), getDoc(noteRef)]);

    if (likeSnap.exists()) {
      await deleteDoc(userLikeRef);
      const currentLikes = noteSnap.exists() ? Number(noteSnap.data()?.likes || 0) : 0;
      if (currentLikes > 0) {
        await updateDoc(noteRef, { likes: increment(-1) });
      }
      return false;
    } else {
      await setDoc(userLikeRef, {
        ...buildNoteSnapshot(noteId, noteData),
        likedAt: serverTimestamp(),
      });
      await updateDoc(noteRef, { likes: increment(1) });
      return true;
    }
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
 * Toggles a bookmark for a note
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
      await deleteDoc(bookmarkRef);
      return false;
    } else {
      await setDoc(bookmarkRef, {
        ...noteData,
        bookmarkedAt: new Date(),
      });
      return true;
    }
  } catch (error) {
    console.error('Error toggling bookmark:', error);
    throw error;
  }
};
