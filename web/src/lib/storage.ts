import { supabase } from './supabase';
import { auth, db } from './firebase';
import { toast } from 'sonner';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { saveNoteToFirestore } from './saveNoteToFirestore';
import { cleanupDeletedNoteReferences } from './engagement';
import {
  checkDuplicateNote,
  computeFileHash,
  computeImageVisualHash,
  computeTextHash,
  getNoteExtractedText,
  isImageFile,
  isPdfFile,
  normalizeSubjectKey,
  validateNoteUploadInput,
} from './noteUtils';
import { computePDFVisualHash, extractTextFromPDF, extractTextFromPDFWithOCR } from './pdfParser';
import { extractTextFromImage } from './tesseractParser';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
export const PRIMARY_ADMIN_EMAIL = 'dishabirari21@gmail.com';

/**
 * Verifies whether the currently signed-in Firebase user is an admin
 * (via custom claim `admin: true`, verified primary admin email, or `/admins/{uid}` doc).
 */
export async function checkIsAdminRole(): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser) return false;

  try {
    const tokenResult = await currentUser.getIdTokenResult();
    if (tokenResult.claims?.admin === true) return true;
    if (currentUser.emailVerified && currentUser.email === PRIMARY_ADMIN_EMAIL) return true;

    const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
    return adminSnap.exists();
  } catch {
    return currentUser.emailVerified && currentUser.email === PRIMARY_ADMIN_EMAIL;
  }
}

async function callNotesStorageEdgeFunction<T>(body: Record<string, unknown>): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to access private storage.');
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase URL or anon key is not configured.');
  }

  const firebaseToken = await currentUser.getIdToken();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/notes-storage`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseToken}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Private storage request failed with status ${res.status}`);
  }
  return data;
}

/**
 * Fetches a short-lived signed read URL for a note from the server-verified `notes-storage` Edge Function.
 * Pending notes are rejected (403) unless the caller is the uploader or an admin.
 */
export async function getSignedNoteUrl(noteId?: string, fallbackUrl?: string): Promise<string> {
  if (noteId) {
    try {
      const data = await callNotesStorageEdgeFunction<{ signedUrl?: string }>({
        action: 'get-signed-url',
        noteId,
      });
      if (data.signedUrl) {
        return data.signedUrl;
      }
    } catch (err) {
      // Only fall back to legacy external HTTP URLs if not backed by private storage (404 / no filePath);
      // 401/403 authorization blocks must surface and never fall back.
      const msg = err instanceof Error ? err.message : String(err);
      const isNoStoragePath = msg.includes('No private storage path');
      if (isNoStoragePath && fallbackUrl && fallbackUrl.startsWith('http')) {
        return fallbackUrl;
      }
      throw err;
    }
  }

  if (fallbackUrl && (fallbackUrl.startsWith('http://') || fallbackUrl.startsWith('https://'))) {
    return fallbackUrl;
  }

  throw new Error('Unable to obtain a signed URL for this note.');
}

/**
 * Resolves full study text for a note: reads `noteContents/{noteId}` / legacy `description`,
 * and if empty (e.g. scanned PDFs or image notes), fetches the signed URL and runs PDF/OCR extraction on demand.
 */
export async function resolveNoteStudyText(note: {
  id: string;
  url?: string;
  fileName?: string;
  fileType?: string;
  description?: string;
}): Promise<string> {
  const storedText = (await getNoteExtractedText(note.id, note.description)).trim();
  if (storedText.length >= 30) {
    return storedText;
  }

  try {
    const signedUrl = await getSignedNoteUrl(note.id, note.url);
    const response = await fetch(signedUrl);
    if (!response.ok) return storedText;

    const blob = await response.blob();
    const mime = note.fileType || blob.type || 'application/pdf';
    const fallbackExt = mime.includes('png') ? 'png' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'pdf';
    const file = new File([blob], note.fileName || `note_${note.id}.${fallbackExt}`, { type: mime });

    if (isPdfFile(file)) {
      const pdfText = (await extractTextFromPDFWithOCR(file)).trim();
      return (pdfText || storedText).slice(0, 50000);
    }
    if (isImageFile(file)) {
      const imgText = (await extractTextFromImage(file)).trim();
      return (imgText || storedText).slice(0, 50000);
    }
  } catch (err) {
    console.warn('On-demand signed-URL text extraction failed:', err);
  }

  return storedText;
}

/**
 * Safely opens a protected/private note using a short-lived signed URL while preserving user gesture
 * so popup blockers on mobile and desktop browsers do not block opening.
 */
export async function openProtectedNote(noteId?: string, fallbackUrl?: string): Promise<void> {
  const previewWin = typeof window !== 'undefined' ? window.open('', '_blank') : null;

  try {
    const signedUrl = await getSignedNoteUrl(noteId, fallbackUrl);
    if (previewWin) {
      previewWin.opener = null;
      previewWin.location.href = signedUrl;
    } else if (typeof window !== 'undefined') {
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    }
  } catch (err: unknown) {
    previewWin?.close();
    const rawMsg = err instanceof Error ? err.message : 'Unable to open protected note.';
    const msg = rawMsg.includes('NOT_FOUND')
      ? 'This note has been deleted or is no longer available.'
      : rawMsg;
    if (typeof window !== 'undefined') {
      toast.error(msg);
    }
  }
}

/**
 * Validates, checks for duplicates (file bytes, PDF/OCR text content, visual page hash, title),
 * requests a server-authorized signed upload URL, uploads into the PRIVATE Supabase `notes` bucket,
 * and persists metadata to Firestore with explicit moderation `status` ('pending' for students, 'published' for admins).
 */
export const uploadFile = async (
  file: File,
  metadata: {
    title: string;
    branch: string;
    semester: string;
    year?: string;
    university?: string;
    category?: string;
    userId: string;
    subject?: string;
    description?: string;
    contentHash?: string;
    textHash?: string;
    visualHash?: string;
    skipDuplicateCheck?: boolean;
    status?: 'pending' | 'published';
  },
  bucket: string = 'notes'
) => {
  let uploadedFilePath: string | null = null;

  try {
    // 1. Validate all file & metadata constraints
    const validated = validateNoteUploadInput({
      file,
      title: metadata.title,
      subject: metadata.subject || 'General',
      branch: metadata.branch,
      semester: metadata.semester,
      university: metadata.university,
      category: metadata.category,
    });

    // 2. Extract PDF text (when not already extracted) & compute file, text, and visual hashes
    let resolvedDescription = metadata.description;
    const isPdf = isPdfFile(file);
    if (!resolvedDescription && isPdf) {
      try {
        resolvedDescription = (await extractTextFromPDF(file)).slice(0, 50000);
      } catch {
        // Non-blocking if PDF is image-only
      }
    }

    const contentHash = metadata.contentHash || (await computeFileHash(file));
    const textHash = metadata.textHash ?? (await computeTextHash(resolvedDescription));
    let visualHash = metadata.visualHash;
    if (!visualHash) {
      if (isPdf && !textHash) {
        visualHash = await computePDFVisualHash(file);
      } else if (isImageFile(file)) {
        visualHash = await computeImageVisualHash(file);
      }
    }

    const isAdmin = await checkIsAdminRole();

    // 3. Check Firestore for duplicates unless the caller already verified in Phase 1
    if (!metadata.skipDuplicateCheck) {
      const dupCheck = await checkDuplicateNote({
        branch: validated.branch,
        semester: validated.semester,
        subject: validated.subject,
        title: validated.title,
        userId: metadata.userId,
        isAdmin,
        contentHash,
        textHash,
        visualHash,
        extractedText: resolvedDescription,
        fileName: file.name,
        fileSize: file.size,
      });

      if (dupCheck.isDuplicate) {
        throw new Error(dupCheck.reason || 'This note or duplicate PDF content already exists.');
      }
    }

    // 4. Request a short-lived single-use signed upload URL from Firebase-verified Edge Function
    const { token, filePath } = await callNotesStorageEdgeFunction<{
      signedUrl: string;
      token: string;
      filePath: string;
    }>({
      action: 'create-upload-url',
      fileName: file.name,
      mimeType: validated.mimeType,
      fileSize: file.size,
    });

    // 5. Upload directly into PRIVATE Supabase bucket via signed upload token
    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(filePath, token, file, {
        contentType: validated.mimeType,
        cacheControl: '3600',
      });

    if (uploadError) {
      throw uploadError;
    }

    uploadedFilePath = filePath;

    // 6. Save metadata & moderation status to Firestore (omitting public URL because bucket is private)
    const computedYear =
      metadata.year || Math.ceil(Math.max(1, Number(validated.semester) || 1) / 2).toString();
    const resolvedStatus: 'pending' | 'published' =
      isAdmin && metadata.status === 'published' ? 'published' : 'pending';

    const docId = await saveNoteToFirestore(
      validated.title,
      validated.subject,
      undefined,
      metadata.userId,
      {
        branch: validated.branch,
        semester: validated.semester,
        year: computedYear,
        university: validated.university,
        category: validated.category,
        description: resolvedDescription || undefined,
        fileName: file.name,
        fileType: validated.mimeType,
        fileSize: file.size,
        filePath,
        contentHash,
        textHash,
        visualHash,
        status: resolvedStatus,
        subjectKey: normalizeSubjectKey(validated.subject),
      }
    );

    return { docId, filePath, status: resolvedStatus, publicUrl: undefined };
  } catch (error: unknown) {
    // Roll back Supabase private file if Firestore write failed after storage upload succeeded
    if (uploadedFilePath) {
      await callNotesStorageEdgeFunction({
        action: 'rollback-upload',
        filePath: uploadedFilePath,
      }).catch((cleanupErr) =>
        console.warn('Failed to clean up orphaned private storage object:', cleanupErr)
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error handling private upload:', message);
    throw error;
  }
};

/**
 * Deletes a note from private Supabase Storage, removes `notes/{noteId}` and `noteContents/{noteId}`,
 * and cleans up user bookmark/like/download snapshots referencing the note.
 */
export const deleteNoteCompletely = async (noteId: string, filePath?: string) => {
  if (filePath || noteId) {
    await callNotesStorageEdgeFunction({
      action: 'delete-object',
      noteId,
      filePath,
    }).catch((err) => console.warn('Failed to remove backing file from private storage:', err));
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'notes', noteId));
  batch.delete(doc(db, 'noteContents', noteId));
  await batch.commit();

  const isAdmin = await checkIsAdminRole();
  await cleanupDeletedNoteReferences(noteId, auth.currentUser?.uid, isAdmin);
};
