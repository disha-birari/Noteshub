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
  embeddingModel?: string;
}

export interface VectorSearchMatch {
  title: string;
  subject: string;
  text: string;
  similarity: number;
}

const getGroqKey = () => process.env.NEXT_PUBLIC_GROQ_API_KEY || '';
const getGeminiKey = () => process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
const getOpenRouterKey = () => process.env.NEXT_PUBLIC_OPENROUTER_API_KEY || '';

/**
 * Transcribes recorded or uploaded lecture audio using Groq Whisper ASR
 * (cascading from whisper-large-v3-turbo to whisper-large-v3).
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

  const extFromType = audio.type.includes('mp4')
    ? 'mp4'
    : audio.type.includes('ogg')
    ? 'ogg'
    : audio.type.includes('wav')
    ? 'wav'
    : audio.type.includes('mpeg') || audio.type.includes('mp3')
    ? 'mp3'
    : 'webm';
  const fileName = audio instanceof File ? audio.name : `lecture_${Date.now()}.${extFromType}`;

  const models = ['whisper-large-v3-turbo', 'whisper-large-v3'];
  let lastError = 'Whisper ASR failed.';

  for (const model of models) {
    const formData = new FormData();
    formData.append('file', audio, fileName);
    formData.append('model', model);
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
      lastError = errData.error?.message || `Whisper ASR (${model}) returned status ${response.status}`;
      continue;
    }

    const data = (await response.json()) as { text?: string };
    const transcript = data.text?.trim();
    if (transcript) {
      return transcript;
    }
    lastError = 'Whisper ASR returned an empty transcript (no speech detected).';
  }

  throw new Error(lastError);
}

/**
 * Deterministic L2-normalized local word + character trigram embedding fallback (256-dim)
 * used only when external neural embedding providers are unavailable.
 */
function buildLocalHashEmbedding(text: string, dims: number = 256): number[] {
  const vec = new Float32Array(dims);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const hashToken = (str: string, seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    }
    return h >>> 0;
  };

  for (const word of tokens) {
    const idx = hashToken(word, 2166136261) % dims;
    const sign = (hashToken(word, 123456789) & 1) === 0 ? 1 : -1;
    vec[idx] += 2 * sign;

    for (let i = 0; i <= word.length - 3; i++) {
      const tri = word.slice(i, i + 3);
      const tIdx = hashToken(tri, 987654321) % dims;
      vec[tIdx] += 1;
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  const mag = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Number((v / mag).toFixed(6)));
}

export interface EmbeddingResult {
  values: number[];
  model: string;
}

/**
 * Generates a semantic embedding vector via OpenRouter (openai/text-embedding-3-small),
 * falling back to Gemini (gemini-embedding-001) or deterministic local hashing.
 */
export async function embedTextWithModel(text: string): Promise<EmbeddingResult> {
  const input = text.slice(0, 8000);
  const openRouterKey = getOpenRouterKey();

  if (openRouterKey) {
    try {
      const response = await fetch('https://openrouter.ai/api/v1/embeddings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'openai/text-embedding-3-small',
          input,
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          data?: { embedding?: number[] }[];
        };
        const values = data.data?.[0]?.embedding;
        if (Array.isArray(values) && values.length > 0) {
          return { values, model: 'openrouter/text-embedding-3-small' };
        }
      }
    } catch {
      // Fall through to Gemini / local fallback
    }
  }

  const geminiKey = getGeminiKey();
  if (geminiKey) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'models/gemini-embedding-001',
            content: { parts: [{ text: input }] },
          }),
        }
      );
      if (response.ok) {
        const data = (await response.json()) as { embedding?: { values?: number[] } };
        const values = data.embedding?.values;
        if (Array.isArray(values) && values.length > 0) {
          return { values, model: 'gemini/gemini-embedding-001' };
        }
      }
    } catch {
      // Fall through to local semantic hash fallback
    }
  }

  return {
    values: buildLocalHashEmbedding(input),
    model: 'local-hash-256',
  };
}

export async function embedText(text: string): Promise<number[]> {
  const res = await embedTextWithModel(text);
  return res.values;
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
      const { values: embedding, model } = await embedTextWithModel(chunks[i]);
      const chunkId = `${noteId}_chunk_${i}`;
      await setDoc(doc(db, 'users', userId, 'noteVectors', chunkId), {
        noteId,
        title,
        subject,
        text: chunks[i],
        embedding,
        embeddingModel: model,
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
 * Searches the user's vectorized notes in Firestore using semantic cosine similarity
 * (matching same embedding vector dimension/space).
 */
export async function searchUserNoteVectors(
  userId: string,
  queryText: string,
  topK: number = 3,
  excludeNoteId?: string
): Promise<VectorSearchMatch[]> {
  try {
    const { values: queryEmbedding } = await embedTextWithModel(queryText);
    const snap = await getDocs(collection(db, 'users', userId, 'noteVectors'));
    const scored: VectorSearchMatch[] = [];

    snap.docs.forEach((d) => {
      const data = d.data() as Partial<NoteVectorChunk>;
      if (excludeNoteId && data.noteId === excludeNoteId) return;
      if (!Array.isArray(data.embedding) || !data.text) return;
      if (data.embedding.length !== queryEmbedding.length) return;
      const similarity = cosineSimilarity(queryEmbedding, data.embedding);
      if (similarity >= 0.28) {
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
