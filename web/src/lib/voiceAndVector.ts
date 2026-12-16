import { db } from './firebase';
import { callAIGateway } from './aiGatewayClient';
import { getNoteExtractedText } from './noteUtils';
import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';

export interface NoteVectorChunk {
  id: string;
  noteId: string;
  sourceType?: 'note' | 'transcript';
  title: string;
  subject: string;
  text: string;
  embedding: number[];
  embeddingModel?: string;
  keywords?: string[];
}

export interface VectorSearchMatch {
  noteId?: string;
  sourceType?: 'note' | 'transcript';
  title: string;
  subject: string;
  text: string;
  similarity: number;
}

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
 * Transcribes recorded or uploaded lecture audio via the server-side `ai-gateway`
 * Edge Function (Groq Whisper ASR with segment timestamps).
 */
export async function transcribeLectureAudioDetailed(audio: Blob | File): Promise<WhisperTranscriptionResult> {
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

  const formData = new FormData();
  formData.append('file', audio, fileName);

  const data = await callAIGateway<{
    text?: string;
    segments?: TranscriptSegment[];
    modelUsed?: string;
  }>(formData);

  const transcript = data.text?.trim();
  if (!transcript) {
    throw new Error('Whisper ASR returned an empty transcript (no speech detected).');
  }

  return {
    text: transcript,
    segments: Array.isArray(data.segments) ? data.segments : [],
    modelUsed: data.modelUsed || 'whisper-large-v3-turbo',
  };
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

const VECTOR_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'are', 'was', 'were', 'have', 'has',
  'had', 'not', 'but', 'you', 'your', 'about', 'into', 'over', 'after', 'before', 'between',
  'under', 'above', 'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'why', 'how',
  'all', 'any', 'both', 'each', 'more', 'most', 'other', 'some', 'such', 'than', 'too',
  'very', 'can', 'will', 'just', 'should', 'now', 'also', 'used', 'using', 'use', 'one',
  'two', 'note', 'notes', 'lecture',
]);

/**
 * Extracts normalized, deduplicated domain keywords ranked by term frequency.
 */
function extractVectorKeywords(
  text: string,
  title?: string,
  subject?: string,
  maxKeywords: number = 24
): string[] {
  const combined = `${title || ''} ${subject || ''} ${text}`.toLowerCase();
  const tokens = combined
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !VECTOR_STOP_WORDS.has(t));

  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([token]) => token);
}

function computeKeywordOverlap(queryKeywords: string[], docKeywords: string[]): number {
  if (queryKeywords.length === 0 || docKeywords.length === 0) return 0;
  const docSet = new Set(docKeywords);
  let hits = 0;
  for (const kw of queryKeywords) {
    if (docSet.has(kw)) hits++;
  }
  return hits / Math.min(queryKeywords.length, 6);
}

/**
 * Generates a semantic embedding vector via the server-side `ai-gateway` Edge Function,
 * supporting `preferredModel` matching and falling back to deterministic local hashing when unavailable.
 */
export async function embedTextWithModel(
  text: string,
  preferredModel?: string
): Promise<EmbeddingResult> {
  const input = text.slice(0, 8000);
  if (preferredModel === 'local-hash-256') {
    return {
      values: buildLocalHashEmbedding(input),
      model: 'local-hash-256',
    };
  }

  try {
    const data = await callAIGateway<{ values?: number[]; model?: string }>({
      action: 'embed',
      text: input,
      ...(preferredModel ? { preferredModel } : {}),
    });
    if (Array.isArray(data.values) && data.values.length > 0) {
      return {
        values: data.values,
        model: data.model || preferredModel || 'openrouter/text-embedding-3-small',
      };
    }
  } catch {
    // Fall through to local semantic hash fallback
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

/**
 * Structure-aware chunker: preserves Markdown headings, slide/unit headers,
 * and paragraph/equation boundaries before packing up to `maxWords`.
 */
export function chunkText(text: string, maxWords: number = 220): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const sections = normalized
    .split(/\n(?=#{1,4}\s+|(?:Unit|Module|Chapter|Slide|Section)\s+\d+|\s*\n)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer: string[] = [];
  let bufferWords = 0;

  const flush = () => {
    if (buffer.length > 0) {
      chunks.push(buffer.join('\n\n'));
      buffer = [];
      bufferWords = 0;
    }
  };

  for (const section of sections) {
    const words = section.split(/\s+/).filter(Boolean);
    if (words.length > maxWords) {
      flush();
      for (let i = 0; i < words.length; i += maxWords) {
        chunks.push(words.slice(i, i + maxWords).join(' '));
      }
      continue;
    }

    if (bufferWords + words.length > maxWords && buffer.length > 0) {
      flush();
    }
    buffer.push(section);
    bufferWords += words.length;
  }
  flush();

  return chunks;
}

/**
 * Vectorizes a lecture transcript or note into chunks (bounded parallel embedding + single batch write)
 * and records lightweight indexing metadata in `users/{userId}/noteVectorMeta/{noteId}`.
 */
export async function vectorizeAndSaveNote(
  userId: string,
  noteId: string,
  title: string,
  subject: string,
  text: string,
  maxChunks: number = 24,
  sourceType: 'note' | 'transcript' = 'note'
): Promise<number> {
  const chunks = chunkText(text, 240).slice(0, maxChunks);
  if (chunks.length === 0) return 0;

  const embeddedChunks: Array<{
    idx: number;
    text: string;
    embedding: number[];
    model: string;
    keywords: string[];
  }> = [];

  // Embed in bounded batches of 4 to balance throughput & rate limits
  for (let start = 0; start < chunks.length; start += 4) {
    const slice = chunks.slice(start, start + 4);
    const results = await Promise.all(
      slice.map(async (chunkBody, offset) => {
        try {
          const { values: embedding, model } = await embedTextWithModel(chunkBody);
          return {
            idx: start + offset,
            text: chunkBody,
            embedding,
            model,
            keywords: extractVectorKeywords(chunkBody, title, subject),
          };
        } catch (err) {
          console.warn('Skipping chunk vectorization:', err);
          return null;
        }
      })
    );
    results.forEach((item) => {
      if (item) embeddedChunks.push(item);
    });
  }

  if (embeddedChunks.length === 0) return 0;

  const batch = writeBatch(db);
  for (const item of embeddedChunks) {
    const chunkId = `${noteId}_chunk_${item.idx}`;
    batch.set(doc(db, 'users', userId, 'noteVectors', chunkId), {
      noteId,
      sourceType,
      title,
      subject,
      text: item.text,
      keywords: item.keywords,
      embedding: item.embedding,
      embeddingModel: item.model,
      createdAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'users', userId, 'noteVectorMeta', noteId), {
    noteId,
    title,
    subject,
    chunkCount: embeddedChunks.length,
    embeddingModel: embeddedChunks[0].model,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return embeddedChunks.length;
}

/**
 * Searches the user's vectorized notes using bounded Firestore candidate retrieval (keywords pre-filter
 * + capped recent fallback), re-embedding per stored provider when dimensions differ and falling back
 * gracefully to deterministic local-hash + lexical scoring if providers differ or are offline.
 */
export async function searchUserNoteVectors(
  userId: string,
  queryText: string,
  topK: number = 3,
  excludeNoteId?: string
): Promise<VectorSearchMatch[]> {
  try {
    const vectorsCol = collection(db, 'users', userId, 'noteVectors');
    const queryKeywords = extractVectorKeywords(queryText, undefined, undefined, 10);

    const candidateMap = new Map<string, Partial<NoteVectorChunk>>();

    if (queryKeywords.length > 0) {
      const kwSnap = await getDocs(
        query(vectorsCol, where('keywords', 'array-contains-any', queryKeywords), limit(40))
      );
      kwSnap.docs.forEach((d) => candidateMap.set(d.id, d.data() as Partial<NoteVectorChunk>));
    }

    // Bounded fallback for legacy chunks without `keywords` or synonym queries with sparse overlap
    if (candidateMap.size < Math.max(topK * 3, 12)) {
      const recentSnap = await getDocs(query(vectorsCol, orderBy('createdAt', 'desc'), limit(60)));
      recentSnap.docs.forEach((d) => {
        if (!candidateMap.has(d.id)) {
          candidateMap.set(d.id, d.data() as Partial<NoteVectorChunk>);
        }
      });
    }

    const candidates = Array.from(candidateMap.values()).filter(
      (data) => !(excludeNoteId && data.noteId === excludeNoteId) && Array.isArray(data.embedding) && Boolean(data.text)
    );
    if (candidates.length === 0) return [];

    const primary = await embedTextWithModel(queryText);
    const localQueryVec =
      primary.model === 'local-hash-256' ? primary.values : buildLocalHashEmbedding(queryText);

    const vectorsByLength = new Map<number, number[]>();
    vectorsByLength.set(primary.values.length, primary.values);
    vectorsByLength.set(localQueryVec.length, localQueryVec);

    // Re-embed query at most once per distinct external model stored across mismatched candidates
    const missingModels = new Set<string>();
    for (const chunk of candidates) {
      const dim = chunk.embedding?.length || 0;
      if (dim > 0 && !vectorsByLength.has(dim) && chunk.embeddingModel && chunk.embeddingModel !== 'local-hash-256') {
        missingModels.add(chunk.embeddingModel);
      }
    }

    if (missingModels.size > 0) {
      await Promise.all(
        Array.from(missingModels).map(async (modelName) => {
          const alt = await embedTextWithModel(queryText, modelName);
          if (alt.model !== 'local-hash-256' && !vectorsByLength.has(alt.values.length)) {
            vectorsByLength.set(alt.values.length, alt.values);
          }
        })
      );
    }

    const tokenizeForBM25 = (str: string) =>
      str
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !VECTOR_STOP_WORDS.has(t));

    const queryTokens = tokenizeForBM25(queryText);
    const docTokenLists = candidates.map((c) =>
      tokenizeForBM25(`${c.title || ''} ${c.subject || ''} ${c.text || ''}`)
    );
    const avgDocLen =
      docTokenLists.reduce((acc, list) => acc + list.length, 0) / Math.max(1, docTokenLists.length);

    const dfMap = new Map<string, number>();
    for (const qTok of new Set(queryTokens)) {
      let df = 0;
      for (const dTokens of docTokenLists) {
        if (dTokens.includes(qTok)) df++;
      }
      dfMap.set(qTok, df);
    }

    const computeBm25 = (dTokens: string[]) => {
      if (queryTokens.length === 0 || dTokens.length === 0) return 0;
      const k1 = 1.5;
      const b = 0.75;
      const tfMap = new Map<string, number>();
      for (const t of dTokens) tfMap.set(t, (tfMap.get(t) || 0) + 1);
      let score = 0;
      for (const qTok of new Set(queryTokens)) {
        const tf = tfMap.get(qTok) || 0;
        if (tf === 0) continue;
        const df = dfMap.get(qTok) || 0;
        const idf = Math.log(1 + (candidates.length - df + 0.5) / (df + 0.5));
        score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dTokens.length) / Math.max(1, avgDocLen)));
      }
      return score;
    };

    interface HybridCandidate {
      match: VectorSearchMatch;
      denseScore: number;
      bm25Score: number;
    }

    const pool: HybridCandidate[] = [];
    candidates.forEach((data, idx) => {
      const chunkVec = data.embedding!;
      const chunkTextStr = data.text!;
      const matchingQueryVec = vectorsByLength.get(chunkVec.length);
      const bm25Score = computeBm25(docTokenLists[idx]);

      let denseScore = 0;
      if (matchingQueryVec && (chunkVec.length !== localQueryVec.length || data.embeddingModel === 'local-hash-256')) {
        denseScore = cosineSimilarity(matchingQueryVec, chunkVec);
      } else {
        const localChunkVec = buildLocalHashEmbedding(chunkTextStr);
        const localSim = cosineSimilarity(localQueryVec, localChunkVec);
        const docKeywords =
          Array.isArray(data.keywords) && data.keywords.length > 0
            ? data.keywords
            : extractVectorKeywords(chunkTextStr, data.title, data.subject, 24);
        const kwSim = computeKeywordOverlap(queryKeywords, docKeywords);
        denseScore = Number((0.65 * localSim + 0.35 * kwSim).toFixed(4));
      }

      if (denseScore >= 0.22 || bm25Score >= 0.8) {
        pool.push({
          match: {
            noteId: data.noteId,
            sourceType: data.sourceType,
            title: data.title || 'Saved Note',
            subject: data.subject || 'General',
            text: chunkTextStr,
            similarity: denseScore,
          },
          denseScore,
          bm25Score,
        });
      }
    });

    if (pool.length === 0) return [];

    // Reciprocal Rank Fusion (RRF) combining Dense Vector + BM25 Sparse rankings
    const byDense = [...pool].sort((a, b) => b.denseScore - a.denseScore);
    const byBm25 = [...pool].sort((a, b) => b.bm25Score - a.bm25Score);
    const denseRankMap = new Map(byDense.map((item, i) => [item, i + 1]));
    const bm25RankMap = new Map(byBm25.map((item, i) => [item, i + 1]));
    const kRrf = 60;

    return pool
      .map((item) => {
        const rDense = denseRankMap.get(item) || pool.length;
        const rBm25 = bm25RankMap.get(item) || pool.length;
        const rrf = 1 / (kRrf + rDense) + 1 / (kRrf + rBm25);
        const blendedSim = Math.min(
          0.99,
          Math.max(item.denseScore, Math.min(0.95, item.bm25Score / 8)) * 0.8 + rrf * 6
        );
        return {
          ...item.match,
          similarity: Number(blendedSim.toFixed(4)),
          _rrf: rrf,
        };
      })
      .sort((a, b) => b._rrf - a._rrf)
      .slice(0, topK)
      .map(({ _rrf: _, ...rest }) => rest);
  } catch (err) {
    console.warn('Vector search failed:', err);
    return [];
  }
}

export interface LibrarySyncProgress {
  processed: number;
  total: number;
  notesIndexed: number;
  chunksSaved: number;
}

/**
 * Vectorizes ALL eligible unindexed Firestore library notes (user's own notes + published notes)
 * into `users/{userId}/noteVectors` using lightweight `noteVectorMeta` manifests so existing
 * large embedding vectors never need to be downloaded during sync.
 */
export async function syncLibraryNotesToVectors(
  userId: string,
  options?: { onProgress?: (progress: LibrarySyncProgress) => void }
): Promise<{
  notesIndexed: number;
  chunksSaved: number;
  totalVectors: number;
}> {
  const [metaSnap, ownSnap, pubSnap] = await Promise.all([
    getDocs(collection(db, 'users', userId, 'noteVectorMeta')),
    getDocs(query(collection(db, 'notes'), where('uploadedBy', '==', userId))),
    getDocs(query(collection(db, 'notes'), where('status', '==', 'published'))),
  ]);

  const indexedNoteIds = new Set<string>(metaSnap.docs.map((d) => d.id));
  const candidates = new Map<string, { title: string; subject: string; description?: string }>();

  [...ownSnap.docs, ...pubSnap.docs].forEach((d) => {
    if (candidates.has(d.id) || indexedNoteIds.has(d.id)) return;
    const data = d.data() as { title?: string; subject?: string; description?: string };
    candidates.set(d.id, {
      title: data.title || 'Library Note',
      subject: data.subject || 'General',
      description: data.description,
    });
  });

  const candidateEntries = Array.from(candidates.entries());
  const total = candidateEntries.length;
  let processed = 0;
  let notesIndexed = 0;
  let chunksSaved = 0;

  for (const [noteId, meta] of candidateEntries) {
    processed++;

    // Backfill manifest for notes indexed before `noteVectorMeta` existed (limit(1) check, no full scan)
    const legacyCheck = await getDocs(
      query(collection(db, 'users', userId, 'noteVectors'), where('noteId', '==', noteId), limit(1))
    );
    if (!legacyCheck.empty) {
      const firstDoc = legacyCheck.docs[0].data() as { embeddingModel?: string };
      await writeBatch(db)
        .set(doc(db, 'users', userId, 'noteVectorMeta', noteId), {
          noteId,
          title: meta.title,
          subject: meta.subject,
          chunkCount: 1,
          embeddingModel: firstDoc.embeddingModel || 'legacy',
          updatedAt: serverTimestamp(),
        })
        .commit()
        .catch(() => {});
      options?.onProgress?.({ processed, total, notesIndexed, chunksSaved });
      continue;
    }

    const inlineDesc = (meta.description || '').trim();
    const resolvedText =
      inlineDesc.length >= 30
        ? inlineDesc
        : (await getNoteExtractedText(noteId, meta.description)).trim();

    if (resolvedText.length >= 30) {
      const saved = await vectorizeAndSaveNote(
        userId,
        noteId,
        meta.title,
        meta.subject,
        resolvedText
      );
      if (saved > 0) {
        notesIndexed++;
        chunksSaved += saved;
      }
    }

    options?.onProgress?.({ processed, total, notesIndexed, chunksSaved });
  }

  const countSnap = await getCountFromServer(collection(db, 'users', userId, 'noteVectors'));

  return {
    notesIndexed,
    chunksSaved,
    totalVectors: countSnap.data().count,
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
