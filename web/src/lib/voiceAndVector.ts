import { db } from './firebase';
import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

export interface NoteVectorChunk {
  id: string;
  noteId: string;
  title: string;
  subject: string;
  text: string;
  embedding: number[];
}

export interface VectorSearchMatch {
  title: string;
  subject: string;
  text: string;
  similarity: number;
}

const getGroqKey = () => process.env.NEXT_PUBLIC_GROQ_API_KEY || '';
const getGeminiKey = () => process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';

/**
 * Transcribes recorded or uploaded lecture audio using Groq Whisper ASR (whisper-large-v3-turbo).
 */
export async function transcribeLectureAudio(audio: Blob | File): Promise<string> {
  const apiKey = getGroqKey();
  if (!apiKey) {
    throw new Error('Groq API key is not configured for Whisper ASR.');
  }
  if (audio.size <= 0) {
    throw new Error('Audio recording is empty.');
  }
  if (audio.size > 25 * 1024 * 1024) {
    throw new Error('Audio file exceeds the 25MB Whisper limit.');
  }

  const fileName = audio instanceof File ? audio.name : `lecture_${Date.now()}.webm`;
  const formData = new FormData();
  formData.append('file', audio, fileName);
  formData.append('model', 'whisper-large-v3-turbo');
  formData.append('response_format', 'json');

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(
      errData.error?.message || `Whisper ASR returned status ${response.status}`
    );
  }

  const data = (await response.json()) as { text?: string };
  const transcript = data.text?.trim();
  if (!transcript) {
    throw new Error('Whisper ASR returned an empty transcript.');
  }
  return transcript;
}

/**
 * Generates a dense semantic embedding vector using Gemini text-embedding-004.
 */
export async function embedText(text: string): Promise<number[]> {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured for embeddings.');
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/text-embedding-004',
        content: {
          parts: [{ text: text.slice(0, 8000) }],
        },
      }),
    }
  );

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(
      errData.error?.message || `Embedding API returned status ${response.status}`
    );
  }

  const data = (await response.json()) as { embedding?: { values?: number[] } };
  const values = data.embedding?.values;
  if (!values || values.length === 0) {
    throw new Error('Embedding API returned an empty vector.');
  }
  return values;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function chunkText(text: string, maxWords: number = 220): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(' '));
  }
  return chunks;
}

/**
 * Vectorizes a lecture transcript or note into chunks and saves embeddings to Firestore.
 */
export async function vectorizeAndSaveNote(
  userId: string,
  noteId: string,
  title: string,
  subject: string,
  text: string
): Promise<number> {
  const chunks = chunkText(text, 220).slice(0, 8);
  let savedCount = 0;

  for (let i = 0; i < chunks.length; i++) {
    try {
      const embedding = await embedText(chunks[i]);
      const chunkId = `${noteId}_chunk_${i}`;
      await setDoc(doc(db, 'users', userId, 'noteVectors', chunkId), {
        noteId,
        title,
        subject,
        text: chunks[i],
        embedding,
        createdAt: serverTimestamp(),
      });
      savedCount++;
    } catch (err) {
      console.warn('Skipping chunk vectorization:', err);
    }
  }

  return savedCount;
}

/**
 * Searches the user's vectorized notes in Firestore using semantic cosine similarity.
 */
export async function searchUserNoteVectors(
  userId: string,
  queryText: string,
  topK: number = 3
): Promise<VectorSearchMatch[]> {
  try {
    const queryEmbedding = await embedText(queryText);
    const snap = await getDocs(collection(db, 'users', userId, 'noteVectors'));
    const scored: VectorSearchMatch[] = [];

    snap.docs.forEach((d) => {
      const data = d.data() as Partial<NoteVectorChunk>;
      if (!Array.isArray(data.embedding) || !data.text) return;
      const similarity = cosineSimilarity(queryEmbedding, data.embedding);
      if (similarity >= 0.35) {
        scored.push({
          title: data.title || 'Saved Note',
          subject: data.subject || 'General',
          text: data.text,
          similarity,
        });
      }
    });

    return scored.sort((a, b) => b.similarity - a.similarity).slice(0, topK);
  } catch (err) {
    console.warn('Vector search failed:', err);
    return [];
  }
}
