import { db } from '@/lib/firebase';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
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
  status?: 'pending' | 'published' | 'rejected';
}

/**
 * Saves note metadata to `notes/{noteId}` and stores large extracted text separately in
 * `noteContents/{noteId}` so list views stay lightweight.
 */
export const saveNoteToFirestore = async (
  title: string,
  subject: string,
  url: string | undefined,
  userId: string,
  extraMetadata: NoteExtraMetadata = {}
) => {
  try {
    const cleanTitle = normalizeText(title);
    const cleanSubject = normalizeText(subject) || 'General';
    const { description: extractedText, ...restMetadata } = extraMetadata;

    const sanitizedExtra = Object.fromEntries(
      Object.entries(restMetadata).filter(([, value]) => value !== undefined && value !== '')
    );

    const noteData: Record<string, unknown> = {
      title: cleanTitle,
      subject: cleanSubject,
      subjectKey: extraMetadata.subjectKey || normalizeSubjectKey(cleanSubject),
      ...(url ? { url } : {}),
      uploadedBy: userId,
      createdAt: serverTimestamp(),
      ...sanitizedExtra,
      status: extraMetadata.status || 'pending',
      branch: extraMetadata.branch?.toLowerCase() || 'general',
      semester: extraMetadata.semester?.toString() || '1',
      year: extraMetadata.year?.toString() || '1',
      views: 0,
      likes: 0,
      downloads: 0,
      qualityScore: 5.0,
    };

    const noteRef = doc(collection(db, 'notes'));
    const batch = writeBatch(db);
    batch.set(noteRef, noteData);

    const cleanExtracted = extractedText?.trim();
    if (cleanExtracted) {
      batch.set(doc(db, 'noteContents', noteRef.id), {
        noteId: noteRef.id,
        text: cleanExtracted.slice(0, 100000),
        ...(extraMetadata.textHash ? { textHash: extraMetadata.textHash } : {}),
        uploadedBy: userId,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return noteRef.id;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error saving note to Firestore:', message);
    throw error;
  }
};
