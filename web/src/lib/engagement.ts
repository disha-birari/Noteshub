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

/**
 * Increments the download count for a note
 */
export const incrementDownload = async (noteId: string) => {
  try {
    const noteRef = doc(db, 'notes', noteId);
    await updateDoc(noteRef, {
      downloads: increment(1),
    });
  } catch (error) {
    console.error('Error incrementing downloads:', error);
  }
};

/**
 * Toggles a per-user like for a note (tracks liked state in users/{userId}/likedNotes/{noteId}).
 * Returns true if liked, false if unliked.
 */
export const toggleLike = async (noteId: string, userId?: string): Promise<boolean> => {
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
      await setDoc(userLikeRef, { likedAt: serverTimestamp() });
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
  onChange: (likedIds: Set<string>) => void
) => {
  const likedCol = collection(db, 'users', userId, 'likedNotes');
  return onSnapshot(
    likedCol,
    (snapshot) => {
      onChange(new Set(snapshot.docs.map((d) => d.id)));
    },
    (error) => {
      console.error('Error subscribing to liked notes:', error);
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
