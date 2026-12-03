import { supabase } from './supabase';
import { db } from './firebase';
import { deleteDoc, doc } from 'firebase/firestore';
import { saveNoteToFirestore } from './saveNoteToFirestore';
import {
  checkDuplicateNote,
  computeFileHash,
  computeImageVisualHash,
  computeTextHash,
  normalizeSubjectKey,
  validateNoteUploadInput,
} from './noteUtils';
import { computePDFVisualHash, extractTextFromPDF } from './pdfParser';

/**
 * Validates, checks for duplicates (file bytes, PDF/OCR text content, visual page hash, title),
 * uploads to Supabase Storage, and persists metadata to Firestore.
 * Cleans up the uploaded storage object automatically if Firestore persistence fails.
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
    textHash?: string;
    visualHash?: string;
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
    const isPdf = validated.mimeType === 'application/pdf' || validated.fileExt === 'pdf';
    if (!resolvedDescription && isPdf) {
      try {
        resolvedDescription = (await extractTextFromPDF(file)).slice(0, 50000);
      } catch {
        // Non-blocking if PDF is image-only
      }
    }

    const contentHash = await computeFileHash(file);
    const textHash = metadata.textHash ?? (await computeTextHash(resolvedDescription));
    let visualHash = metadata.visualHash;
    if (!visualHash) {
      if (isPdf && !textHash) {
        visualHash = await computePDFVisualHash(file);
      } else if (validated.mimeType.startsWith('image/')) {
        visualHash = await computeImageVisualHash(file);
      }
    }

    // 3. Check Firestore for duplicate file, duplicate PDF/text content, duplicate scan/handwritten page, or duplicate title
    const dupCheck = await checkDuplicateNote({
      branch: validated.branch,
      semester: validated.semester,
      subject: validated.subject,
      title: validated.title,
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

    const fileName = `${metadata.userId}/${Math.random().toString(36).substring(2)}_${Date.now()}.${validated.fileExt}`;
    const filePath = `${fileName}`;

    // 4. Upload to Supabase Storage
    const { error } = await supabase.storage.from(bucket).upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: validated.mimeType,
    });

    if (error) {
      throw error;
    }

    uploadedFilePath = filePath;

    // 5. Get the public URL from Supabase
    const {
      data: { publicUrl },
    } = supabase.storage.from(bucket).getPublicUrl(filePath);

    // 6. Save metadata & content hashes to Firestore
    const computedYear =
      metadata.year || Math.ceil(Math.max(1, Number(validated.semester) || 1) / 2).toString();

    const docId = await saveNoteToFirestore(
      validated.title,
      validated.subject,
      publicUrl,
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
        subjectKey: normalizeSubjectKey(validated.subject),
      }
    );

    return { publicUrl, docId };
  } catch (error: unknown) {
    // Roll back Supabase file if Firestore write failed after storage upload succeeded
    if (uploadedFilePath) {
      await supabase.storage
        .from(bucket)
        .remove([uploadedFilePath])
        .catch((cleanupErr) => console.warn('Failed to clean up orphaned storage object:', cleanupErr));
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error handling upload:', message);
    throw error;
  }
};

/**
 * Deletes a note from Firestore and cleans up its backing file from Supabase Storage if present.
 */
export const deleteNoteCompletely = async (
  noteId: string,
  filePath?: string,
  bucket: string = 'notes'
) => {
  await deleteDoc(doc(db, 'notes', noteId));
  if (filePath) {
    await supabase.storage
      .from(bucket)
      .remove([filePath])
      .catch((err) => console.warn('Failed to remove backing file from storage:', err));
  }
};

/**
 * Lists all files in a bucket folder (Supabase version)
 */
export const listFiles = async (path: string = '', bucket: string = 'notes') => {
  try {
    const { data, error } = await supabase.storage.from(bucket).list(path);
    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error listing files:', error);
    throw error;
  }
};
