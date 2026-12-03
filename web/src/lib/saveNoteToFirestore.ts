import { db } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';

export interface NoteExtraMetadata {
  branch?: string;
  semester?: string;
  year?: string;
  description?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  filePath?: string;
}

/**
 * Saves a note's metadata to Firestore
 * @param title Title of the note
 * @param subject Subject of the note
 * @param url Public URL of the file (from Supabase)
 * @param userId ID of the user who uploaded the note
 * @param extraMetadata Additional fields like branch, semester, etc.
 */
export const saveNoteToFirestore = async (
  title: string,
  subject: string,
  url: string,
  userId: string,
  extraMetadata: NoteExtraMetadata = {}
) => {
  try {
    // Strip undefined fields because Firestore rejects undefined property values
    const sanitizedExtra = Object.fromEntries(
      Object.entries(extraMetadata).filter(([, value]) => value !== undefined && value !== '')
    );

    const noteData = {
      title,
      subject,
      url,
      uploadedBy: userId,
      createdAt: serverTimestamp(),
      ...sanitizedExtra,
      branch: extraMetadata.branch?.toLowerCase() || 'general',
      semester: extraMetadata.semester?.toString() || '1',
      year: extraMetadata.year?.toString() || '1',
      views: 0,
      likes: 0,
      downloads: 0,
      qualityScore: 5.0,
    };

    const docRef = await addDoc(collection(db, 'notes'), noteData);
    return docRef.id;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error saving note to Firestore:', message);
    throw error;
  }
};
