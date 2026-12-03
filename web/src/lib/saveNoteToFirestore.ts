import { db } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { normalizeSubjectKey, normalizeText } from './noteUtils';

export interface NoteExtraMetadata {
  branch?: string;
  semester?: string;
  year?: string;
  university?: string;
  category?: string;
  description?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  filePath?: string;
  contentHash?: string;
  textHash?: string;
  visualHash?: string;
  subjectKey?: string;
}

/**
 * Saves a note's metadata to Firestore.
 */
export const saveNoteToFirestore = async (
  title: string,
  subject: string,
  url: string,
  userId: string,
  extraMetadata: NoteExtraMetadata = {}
) => {
  try {
    const cleanTitle = normalizeText(title);
    const cleanSubject = normalizeText(subject) || 'General';

    const sanitizedExtra = Object.fromEntries(
      Object.entries(extraMetadata).filter(([, value]) => value !== undefined && value !== '')
    );

    const noteData = {
      title: cleanTitle,
      subject: cleanSubject,
      subjectKey: extraMetadata.subjectKey || normalizeSubjectKey(cleanSubject),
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
