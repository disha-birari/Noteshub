import { db } from './firebase';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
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

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface WhisperTranscriptionResult {
  text: string;
  segments: TranscriptSegment[];
  modelUsed: string;
}

/**
 * Transcribes recorded or uploaded lecture audio using Groq Whisper ASR
 * with segment timestamps (cascading from whisper-large-v3-turbo to whisper-large-v3).
 */
export async function transcribeLectureAudioDetailed(audio: Blob | File): Promise<WhisperTranscriptionResult> {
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
    formData.append('response_format', 'verbose_json');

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

    const data = (await response.json()) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };
    const transcript = data.text?.trim();
    if (transcript) {
      const segments: TranscriptSegment[] = Array.isArray(data.segments)
        ? data.segments
            .filter((s) => typeof s.text === 'string' && s.text.trim().length > 0)
            .map((s) => ({
              start: Number(s.start || 0),
              end: Number(s.end || 0),
              text: String(s.text || '').trim(),
            }))
        : [];
      return { text: transcript, segments, modelUsed: model };
    }
    lastError = 'Whisper ASR returned an empty transcript (no speech detected).';
  }

  throw new Error(lastError);
}

export async function transcribeLectureAudio(audio: Blob | File): Promise<string> {
  const result = await transcribeLectureAudioDetailed(audio);
  return result.text;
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

/**
 * Vectorizes existing Firestore library notes (user's own notes + published notes with extracted text)
 * into users/{userId}/noteVectors so voice queries match uploaded study notes too.
 */
export async function syncLibraryNotesToVectors(userId: string): Promise<{
  notesIndexed: number;
  chunksSaved: number;
  totalVectors: number;
}> {
  const existingVectorsSnap = await getDocs(collection(db, 'users', userId, 'noteVectors'));
  const indexedNoteIds = new Set<string>();
  existingVectorsSnap.docs.forEach((d) => {
    const noteId = (d.data() as { noteId?: string }).noteId;
    if (noteId) indexedNoteIds.add(noteId);
  });

  const [ownSnap, pubSnap] = await Promise.all([
    getDocs(query(collection(db, 'notes'), where('uploadedBy', '==', userId))),
    getDocs(query(collection(db, 'notes'), where('status', '==', 'published'))),
  ]);

  const seenNotes = new Map<string, { title: string; subject: string; description: string }>();
  [...ownSnap.docs, ...pubSnap.docs].forEach((d) => {
    if (seenNotes.has(d.id) || indexedNoteIds.has(d.id)) return;
    const data = d.data() as { title?: string; subject?: string; description?: string };
    const desc = (data.description || '').trim();
    if (desc.length < 30) return;
    seenNotes.set(d.id, {
      title: data.title || 'Library Note',
      subject: data.subject || 'General',
      description: desc,
    });
  });

  let notesIndexed = 0;
  let chunksSaved = 0;

  for (const [noteId, meta] of Array.from(seenNotes.entries()).slice(0, 12)) {
    const saved = await vectorizeAndSaveNote(
      userId,
      noteId,
      meta.title,
      meta.subject,
      meta.description
    );
    if (saved > 0) {
      notesIndexed++;
      chunksSaved += saved;
    }
  }

  return {
    notesIndexed,
    chunksSaved,
    totalVectors: existingVectorsSnap.size + chunksSaved,
  };
}

function escapePdfText(str: string): string {
  return str
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars: number = 88): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a valid multi-page ASCII PDF File in-browser from structured lecture notes & transcript,
 * ready to pass into uploadFile() with full duplicate checks and private Storage upload.
 */
export function buildLecturePdfFile(title: string, subject: string, bodyText: string): File {
  const safeTitle = title.trim() || 'Voice Lecture Note';
  const rawLines = `${safeTitle}\nSubject: ${subject}\nGenerated by Noteshub Voice Assistant\n${'-'.repeat(60)}\n\n${bodyText}`
    .replace(/\r\n/g, '\n')
    .split('\n');

  const wrapped: string[] = [];
  for (const line of rawLines) {
    if (!line.trim()) {
      wrapped.push('');
    } else {
      wrapped.push(...wrapLine(line, 86));
    }
  }

  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += linesPerPage) {
    pages.push(wrapped.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([safeTitle]);

  // PDF Objects:
  // 1: Catalog, 2: Pages, 3: Font (Helvetica), then pairs of (Page, Content)
  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 4 + p * 2;
    pageObjectIds.push(pageObjId);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 4 + p * 2;
    const contentObjId = pageObjId + 1;
    const ops = ['BT', '/F1 10.5 Tf', '54 748 Td', '14 TL'];
    pages[p].forEach((ln, idx) => {
      const escaped = escapePdfText(ln);
      if (idx === 0) ops.push(`(${escaped}) Tj`);
      else ops.push(`T* (${escaped}) Tj`);
    });
    ops.push('ET');
    const stream = ops.join('\n');
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const slug = safeTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'lecture_note';
  return new File([pdf], `${slug}.pdf`, { type: 'application/pdf' });
}
