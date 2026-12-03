import { supabase } from './supabase';
import { saveNoteToFirestore } from './saveNoteToFirestore';

/**
 * Uploads a file to Supabase Storage
 * @param file The file to upload
 * @param metadata Metadata for the note (title, branch, semester, etc.)
 * @param bucket The name of the bucket (default: 'notes')
 * @returns The public URL of the uploaded file and Firestore document ID
 */
export const uploadFile = async (
  file: File, 
  metadata: { 
    title: string; 
    branch: string; 
    semester: string; 
    year?: string;
    userId: string;
    subject?: string;
    description?: string;
  },
  bucket: string = 'notes'
) => {
  try {
    // 1. Validate file existence
    if (!file) throw new Error("No file selected.");

    // 2. Validate MIME type for security
    const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    if (!allowedMimeTypes.includes(file.type)) {
      throw new Error("Invalid file type. Only PDF documents and PNG/JPEG images are allowed.");
    }

    // 3. Validate file extension
    const fileExt = file.name.split('.').pop()?.toLowerCase();
    const allowedExtensions = ['pdf', 'png', 'jpg', 'jpeg'];
    if (!fileExt || !allowedExtensions.includes(fileExt)) {
      throw new Error("Invalid file extension. Allowed extensions are: .pdf, .png, .jpg, .jpeg");
    }

    // 4. Validate file size (Limit to 25MB)
    const maxSizeBytes = 25 * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      throw new Error("File size exceeds the 25MB limit.");
    }

    const fileName = `${metadata.userId}/${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
    const filePath = `${fileName}`;

    // 5. Upload to Supabase Storage
    const { error } = await supabase.storage
      .from(bucket)
      .upload(filePath, file, {
        cacheControl: '3600',
        upsert: false
      });

    if (error) {
      throw error;
    }

    // 6. Get the public URL from Supabase
    const { data: { publicUrl } } = supabase.storage
      .from(bucket)
      .getPublicUrl(filePath);

    // 7. Save metadata to Firestore using the utility
    const computedYear = metadata.year || Math.ceil(Math.max(1, Number(metadata.semester) || 1) / 2).toString();
    const docId = await saveNoteToFirestore(
      metadata.title,
      metadata.subject || 'General',
      publicUrl,
      metadata.userId,
      {
        branch: metadata.branch,
        semester: metadata.semester,
        year: computedYear,
        description: metadata.description,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        filePath: filePath
      }
    );

    return { publicUrl, docId };

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Error handling upload:', message);
    throw error;
  }
};

/**
 * Lists all files in a bucket folder (Supabase version)
 * @param path The path inside the bucket
 * @param bucket The name of the bucket
 */
export const listFiles = async (path: string = '', bucket: string = 'notes') => {
  try {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(path);
      
    if (error) {
      throw error;
    }
    
    return data;
  } catch (error) {
    console.error('Error listing files:', error);
    throw error;
  }
};
