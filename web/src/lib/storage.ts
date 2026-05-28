import { storage } from './firebase';
import { ref, uploadBytes, getDownloadURL, listAll } from 'firebase/storage';
import { saveNoteToFirestore } from './saveNoteToFirestore';

/**
 * Uploads a file to Firebase Storage
 * @param file The file to upload
 * @param metadata Metadata for the note (title, branch, semester, etc.)
 * @param bucket The name of the bucket (default: 'notes')
 * @returns The public URL of the uploaded file
 */
export const uploadFile = async (
  file: File, 
  metadata: { 
    title: string; 
    branch: string; 
    semester: string; 
    userId: string;
    subject?: string;
    description?: string;
  },
  bucket: string = 'notes'
) => {
  try {
    // 1. Validate MIME type and extension for safety
    if (!file) throw new Error("No file selected.");
    const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    if (!allowedMimeTypes.includes(file.type)) {
      throw new Error("Invalid file type. Only PDF documents and PNG/JPEG images are allowed.");
    }
    const fileExt = file.name.split('.').pop()?.toLowerCase();
    const allowedExtensions = ['pdf', 'png', 'jpg', 'jpeg'];
    if (!fileExt || !allowedExtensions.includes(fileExt)) {
      throw new Error("Invalid file extension. Allowed extensions are: .pdf, .png, .jpg, .jpeg");
    }

    const fileName = `${metadata.userId}/${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
    const filePath = `${fileName}`;

    // 1. Upload to Firebase Storage
    const storageRef = ref(storage, `${bucket}/${filePath}`);
    const uploadResult = await uploadBytes(storageRef, file, {
      contentType: file.type // Set content type explicitly
    });

    // 2. Get the download URL
    const publicUrl = await getDownloadURL(uploadResult.ref);

    // 3. Save metadata to Firestore using the utility
    const docId = await saveNoteToFirestore(
      metadata.title,
      metadata.subject || 'General',
      publicUrl,
      metadata.userId,
      {
        branch: metadata.branch,
        semester: metadata.semester,
        description: metadata.description,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        filePath: filePath
      }
    );

    return { publicUrl, docId };

  } catch (error: any) {
    console.error('Error handling upload:', error.message || error);
    throw error;
  }
};

/**
 * Lists all files in a bucket folder (Firebase version)
 * @param path The path inside the bucket
 * @param bucket The name of the bucket
 */
export const listFiles = async (path: string = '', bucket: string = 'notes') => {
  try {
    const folderRef = ref(storage, `${bucket}/${path}`);
    const res = await listAll(folderRef);
    return res.items;
  } catch (error) {
    console.error('Error listing files:', error);
    throw error;
  }
};
