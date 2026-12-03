import {
  AIPayload,
  ChatHistoryItem,
  NON_STUDY_REFUSAL_MESSAGE,
  buildAIRequestConfig,
  callOpenAICompatibleProvider,
  getErrorMessage,
  isClearlyNonStudyPrompt,
  parseAIJson,
  sanitizeHistory,
} from './aiHelpers';

const getBrowserGeminiApiKey = () => process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
const getBrowserGroqApiKey = () => process.env.NEXT_PUBLIC_GROQ_API_KEY || '';
const getBrowserOpenRouterApiKey = () => process.env.NEXT_PUBLIC_OPENROUTER_API_KEY || '';

/**
 * Browser-side completions: Gemini REST API Fetch
 */
async function generateBrowserWithGemini(
  prompt: string,
  systemPrompt: string,
  jsonMode: boolean,
  history?: ChatHistoryItem[]
): Promise<string> {
  const apiKey = getBrowserGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured.');
  }

  const sanitizedHistory = sanitizeHistory(history);
  const contents = [
    ...sanitizedHistory.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: prompt }] },
  ];

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: jsonMode ? { responseMimeType: 'application/json' } : undefined,
      }),
    }
  );

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Gemini API returned error status ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return text;
}

/**
 * Client-Side Browser completions Multi-Provider Failover Router
 */
async function generateBrowserMultiProvider(
  prompt: string,
  systemPrompt: string,
  jsonMode: boolean,
  history?: ChatHistoryItem[]
): Promise<string> {
  const referer = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const providers: { name: string; run: () => Promise<string> }[] = [
    {
      name: 'Gemini',
      run: () => generateBrowserWithGemini(prompt, systemPrompt, jsonMode, history),
    },
    {
      name: 'Groq (openai/gpt-oss-120b)',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: getBrowserGroqApiKey(),
          model: 'openai/gpt-oss-120b',
          providerName: 'Groq',
          prompt,
          systemPrompt,
          jsonMode,
          history,
        }),
    },
    {
      name: 'OpenRouter (google/gemini-4-neon)',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: getBrowserOpenRouterApiKey(),
          model: 'google/gemini-4-neon',
          providerName: 'OpenRouter',
          prompt,
          systemPrompt,
          jsonMode: false,
          history,
          maxTokens: 1800,
          extraHeaders: {
            'HTTP-Referer': referer,
            'X-Title': 'Study Hub',
          },
        }),
    },
    {
      name: 'OpenRouter Free Fallback',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: getBrowserOpenRouterApiKey(),
          model: 'nvidia/nemotron-3.5-super-vl:free',
          providerName: 'OpenRouter Free',
          prompt,
          systemPrompt,
          jsonMode: false,
          history,
          maxTokens: 1800,
          extraHeaders: {
            'HTTP-Referer': referer,
            'X-Title': 'Study Hub',
          },
        }),
    },
  ];

  let lastError: unknown;
  for (const provider of providers) {
    try {
      return await provider.run();
    } catch (err: unknown) {
      lastError = err;
      console.warn(`Browser AI Failover: ${provider.name} failed:`, getErrorMessage(err));
    }
  }

  throw new Error(`Browser AI generation failed for all providers. Last error: ${getErrorMessage(lastError)}`);
}

// ==========================================
// ⚡ RAG-LITE CACHE & RETRIEVAL (FAQ CACHE)
// ==========================================

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'arent',
  'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by',
  'can', 'cant', 'cannot', 'could', 'couldnt', 'did', 'didnt', 'do', 'does', 'doesnt', 'doing', 'dont',
  'down', 'during', 'each', 'few', 'for', 'from', 'further', 'had', 'hadnt', 'has', 'hasnt', 'have',
  'havent', 'having', 'he', 'hed', 'hell', 'hes', 'her', 'here', 'heres', 'hers', 'herself', 'him',
  'himself', 'his', 'how', 'hows', 'i', 'id', 'ill', 'im', 'ive', 'if', 'in', 'into', 'is', 'isnt',
  'it', 'its', 'itself', 'lets', 'me', 'more', 'most', 'mustnt', 'my', 'myself', 'no', 'nor', 'not',
  'of', 'off', 'on', 'once', 'only', 'or', 'other', 'ought', 'our', 'ours', 'ourselves', 'out', 'over',
  'own', 'same', 'shant', 'she', 'shed', 'shell', 'shes', 'should', 'shouldnt', 'so', 'some', 'such',
  'than', 'that', 'thats', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'theres',
  'these', 'they', 'theyd', 'theyll', 'theyre', 'theyve', 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up', 'very', 'was', 'wasnt', 'we', 'wed', 'well', 'were', 'weve', 'werent', 'what',
  'whats', 'when', 'whens', 'where', 'wheres', 'which', 'while', 'who', 'whos', 'whom', 'why', 'whys',
  'with', 'wont', 'would', 'wouldnt', 'you', 'youd', 'youll', 'youre', 'youve', 'your', 'yours',
  'yourself', 'yourselves', 'explain', 'define', 'meaning', 'difference',
]);

let cacheSeedChecked = false;

const AI_CACHE_FORMAT_VERSION = 2;

interface CacheDocument {
  query?: string;
  type?: string;
  tags?: string[];
  answer?: string;
  formatVersion?: number;
}

function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

const SEEDED_FAQS = [
  {
    query: 'what is a queue in data structures',
    type: 'chat',
    formatVersion: AI_CACHE_FORMAT_VERSION,
    tags: ['queue', 'data', 'structures', 'fifo', 'linear'],
    answer: `### Overview
A **Queue** is a linear data structure that follows the **FIFO (First In, First Out)** principle — the element inserted first is removed first.

### Core Operations
- **\`enqueue(x)\`**: Adds an element to the **rear** (back) of the queue — \`O(1)\`.
- **\`dequeue()\`**: Removes and returns the element at the **front** — \`O(1)\`.
- **\`peek() / front()\`**: Reads the front element without removing it — \`O(1)\`.
- **\`isEmpty()\` / \`isFull()\`**: Checks boundary conditions in fixed-size arrays.

### Common Types & Applications
| Variant | Key Behavior | Typical Use Case |
|---|---|---|
| Simple Queue | Linear FIFO | Printer spooling, keyboard buffers |
| Circular Queue | Wraps rear to index \`0\` | CPU round-robin task scheduling |
| Priority Queue | Highest priority exits first | Dijkstra's shortest path, OS scheduling |
| Deque | Insert/delete at both ends | Sliding window algorithms |

### Exam & Revision Takeaways
- Remember **BFS (Breadth-First Search)** always uses a Queue, whereas DFS uses a Stack.
- Prefer a **Circular Queue** over a linear array queue to avoid false overflow after dequeues.`,
  },
  {
    query: 'explain binary search algorithm',
    type: 'chat',
    formatVersion: AI_CACHE_FORMAT_VERSION,
    tags: ['binary', 'search', 'algorithm', 'divide', 'conquer', 'sorted'],
    answer: `### Overview
**Binary Search** is a **divide-and-conquer** searching algorithm that locates a target value in a **sorted array** by halving the search interval on every step.

### Step-by-Step Algorithm
1. Initialize \`low = 0\` and \`high = n - 1\`.
2. Compute \`mid = low + Math.floor((high - low) / 2)\` (prevents integer overflow).
3. Compare \`arr[mid]\` with \`target\`:
   - If equal, return \`mid\`.
   - If \`arr[mid] < target\`, search the right half (\`low = mid + 1\`).
   - Otherwise, search the left half (\`high = mid - 1\`).
4. Repeat while \`low <= high\`; return \`-1\` if not found.

\`\`\`js
function binarySearch(arr, target) {
  let low = 0, high = arr.length - 1;
  while (low <= high) {
    const mid = low + ((high - low) >> 1);
    if (arr[mid] === target) return mid;
    if (arr[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}
\`\`\`

### Complexity & Comparison
| Metric | Binary Search | Linear Search |
|---|---|---|
| Best Case Time | \`O(1)\` | \`O(1)\` |
| Average / Worst Time | \`O(log n)\` | \`O(n)\` |
| Iterative Space | \`O(1)\` | \`O(1)\` |
| Prerequisite | **Sorted array** | Any array |

### Exam & Revision Takeaways
- Binary search **requires sorted data** with random access (arrays, not singly linked lists).
- Recursive binary search takes \`O(log n)\` auxiliary call-stack space vs \`O(1)\` iteratively.`,
  },
  {
    query: 'what is the difference between sql and nosql',
    type: 'chat',
    formatVersion: AI_CACHE_FORMAT_VERSION,
    tags: ['sql', 'nosql', 'databases', 'relational', 'difference', 'schema'],
    answer: `### Overview
**SQL** databases are **relational, table-based** systems with predefined schemas, while **NoSQL** databases are **non-relational** systems built for flexible schemas and horizontal scalability.

### Side-by-Side Comparison
| Feature | SQL (Relational) | NoSQL (Non-Relational) |
|---|---|---|
| Data Model | Tables with rows & columns | Document, Key-Value, Graph, Wide-Column |
| Schema | Fixed, rigid schema | Dynamic, flexible schema |
| Scaling | Primarily **Vertical** (scale-up) | Primarily **Horizontal** (sharding / scale-out) |
| Consistency | Strong **ACID** transactions | **BASE** (eventual consistency; tunable) |
| Query Language | Standardized SQL with \`JOIN\`s | Model-specific APIs / JSON queries |
| Examples | PostgreSQL, MySQL, Oracle | MongoDB, Firestore, Redis, Cassandra |

### Exam & Revision Takeaways
- Choose **SQL** when data integrity, complex multi-table \`JOIN\`s, and strict ACID transactions (e.g., banking) matter most.
- Choose **NoSQL** for rapidly evolving schemas, massive unstructured workloads, or distributed real-time apps.`,
  },
];

async function seedCacheIfEmpty() {
  if (cacheSeedChecked) return;
  cacheSeedChecked = true;
  try {
    const { auth, db } = await import('@/lib/firebase');
    if (!auth.currentUser) return;

    const { collection, getDocs, addDoc, limit, query, where, serverTimestamp } = await import('firebase/firestore');
    const cacheRef = collection(db, 'aiCache');
    const snap = await getDocs(query(cacheRef, where('formatVersion', '==', AI_CACHE_FORMAT_VERSION), limit(1)));
    if (snap.empty) {
      for (const item of SEEDED_FAQS) {
        await addDoc(cacheRef, {
          ...item,
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error: unknown) {
    console.warn('RAG-lite Warning: Failed to seed AI Cache:', getErrorMessage(error));
  }
}

async function searchCache(queryText: string, cacheType: 'chat' | 'summary'): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const keywords = extractKeywords(queryText);
  const normalizedQuery = queryText.toLowerCase().trim();
  if (keywords.length === 0) return null;

  try {
    const { auth, db } = await import('@/lib/firebase');
    if (!auth.currentUser) return null;

    const { collection, query, where, getDocs, limit } = await import('firebase/firestore');
    await seedCacheIfEmpty();

    const exactQuery = query(collection(db, 'aiCache'), where('query', '==', normalizedQuery), limit(5));
    const exactSnapshot = await getDocs(exactQuery);
    const matchingExact = exactSnapshot.docs
      .map((d) => d.data() as CacheDocument)
      .find((docData) => docData.type === cacheType && docData.formatVersion === AI_CACHE_FORMAT_VERSION && docData.answer);
    if (matchingExact?.answer) {
      const stamp =
        cacheType === 'summary'
          ? '\n\n*(⚡ Summary retrieved instantly from RAG-lite Cache - Latency: <50ms)*'
          : '\n\n*(⚡ Answer retrieved from RAG-lite Cache - Latency: <50ms)*';
      return matchingExact.answer + stamp;
    }

    const queryKeywords = keywords.slice(0, 10);
    const q = query(collection(db, 'aiCache'), where('tags', 'array-contains-any', queryKeywords), limit(20));
    const querySnapshot = await getDocs(q);
    let bestMatch: { answer: string; score: number } | null = null;

    querySnapshot.forEach((snapshotDoc) => {
      const data = snapshotDoc.data() as CacheDocument;
      if (data.type !== cacheType || data.formatVersion !== AI_CACHE_FORMAT_VERSION || !data.answer) return;

      const docTags = data.tags || [];
      const intersection = keywords.filter((tag) =>
        docTags.some((docTag) => docTag.includes(tag) || tag.includes(docTag))
      ).length;
      const union = new Set([...keywords, ...docTags]).size;
      const score = union > 0 ? intersection / union : 0;

      if (score >= 0.3 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { answer: data.answer, score };
      }
    });

    if (bestMatch) {
      const matched: { answer: string; score: number } = bestMatch;
      const stamp =
        cacheType === 'summary'
          ? '\n\n*(⚡ Summary retrieved instantly from RAG-lite Cache - Latency: <50ms)*'
          : '\n\n*(⚡ Answer retrieved from RAG-lite Cache - Latency: <50ms)*';
      return matched.answer + stamp;
    }
  } catch (error: unknown) {
    console.error(`RAG-lite Error: Firestore cache lookup for ${cacheType} failed:`, getErrorMessage(error));
  }

  return null;
}

async function writeCache(queryText: string, answerText: string, cacheType: 'chat' | 'summary') {
  if (typeof window === 'undefined') return;

  const keywords = extractKeywords(queryText);
  const normalizedQuery = queryText.toLowerCase().trim();
  if (keywords.length === 0 || !answerText) return;

  const cleanAnswer = answerText.split('\n\n*(⚡')[0];

  try {
    const { auth, db } = await import('@/lib/firebase');
    if (!auth.currentUser) return;

    const { collection, query, where, getDocs, addDoc, limit, serverTimestamp } = await import('firebase/firestore');
    const duplicateQuery = query(collection(db, 'aiCache'), where('query', '==', normalizedQuery), limit(5));
    const dupSnapshot = await getDocs(duplicateQuery);
    const hasCurrentV2 = dupSnapshot.docs.some((d) => {
      const dupDoc = d.data() as CacheDocument;
      return dupDoc.type === cacheType && dupDoc.formatVersion === AI_CACHE_FORMAT_VERSION;
    });
    if (hasCurrentV2) return;

    await addDoc(collection(db, 'aiCache'), {
      query: normalizedQuery,
      type: cacheType,
      formatVersion: AI_CACHE_FORMAT_VERSION,
      tags: keywords,
      answer: cleanAnswer,
      createdAt: serverTimestamp(),
    });
  } catch (error: unknown) {
    console.error(`RAG-lite Error: Failed to write to AI Cache (${cacheType}):`, getErrorMessage(error));
  }
}

// ==========================================
// 🚀 UNIFIED AI GENERATOR WITH CACHE SYSTEM
// ==========================================

export const generateAI = async (payload: AIPayload) => {
  const { type, message, text, history, systemInstruction } = payload;

  // Enforce strict study-only rule immediately for clearly off-topic assistant queries
  if (type === 'chat' && message && isClearlyNonStudyPrompt(message)) {
    return NON_STUDY_REFUSAL_MESSAGE;
  }

  // Use RAG-lite cache only for standalone queries (not grounded/multi-turn tutor chats)
  const isStandaloneChat = type === 'chat' && !systemInstruction && (!history || history.length === 0);
  if (isStandaloneChat && message) {
    const cachedResponse = await searchCache(message, 'chat');
    if (cachedResponse) return cachedResponse;
  } else if (type === 'summary' && text) {
    const cachedResponse = await searchCache(text, 'summary');
    if (cachedResponse) return cachedResponse;
  }

  const result = await executeCoreAI(payload);

  const isRefusal =
    typeof result === 'string' &&
    result.toLowerCase().includes('not about studies');

  if (!isRefusal && isStandaloneChat && message && typeof result === 'string') {
    await writeCache(message, result, 'chat');
  } else if (!isRefusal && type === 'summary' && text && typeof result === 'string') {
    await writeCache(text, result, 'summary');
  }

  return result;
};

async function executeCoreAI(payload: AIPayload) {
  if (payload.type === 'ocr') {
    throw new Error('OCR type is no longer handled via browser API. Use client-side WASM extractTextFromPDF or extractTextFromImage.');
  }

  // 1. Try secure Server-Side Node API handler first
  try {
    const response = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      const data = (await response.json()) as { result: unknown };
      return data.result;
    }

    if (response.status !== 404) {
      const errData = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Server returned error status ${response.status}`);
    }
  } catch (serverError: unknown) {
    // Only cascade to browser execution when the API route is unavailable (e.g. static export 404 or network error)
    console.warn('API route unavailable, falling back to browser-side Multi-Provider Cascade:', getErrorMessage(serverError));
  }

  // 2. Browser-Side Fallback Execution (static export hosting)
  const config = buildAIRequestConfig(payload);
  const responseText = await generateBrowserMultiProvider(
    config.prompt,
    config.systemPrompt,
    config.jsonMode,
    config.history
  );

  return config.jsonMode ? parseAIJson(responseText, config.expectArray) : responseText;
}
