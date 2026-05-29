/**
 * Helper to retrieve Groq client-side API key dynamically
 */
const getBrowserGroqApiKey = () => {
  return process.env.NEXT_PUBLIC_GROQ_API_KEY || "";
};

/**
 * Browser-side fallback API client to call Groq completions directly
 * (Used for static HTML exports where Next.js server route handlers are absent)
 */
async function generateBrowserWithGroq(prompt: string, systemPrompt: string = "You are a helpful academic assistant.", jsonMode: boolean = false) {
  const apiKey = getBrowserGroqApiKey();
  if (!apiKey) {
    throw new Error("NEXT_PUBLIC_GROQ_API_KEY is missing. Please set it in your .env.local or deployment environment.");
  }

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt }
      ],
      temperature: 0.2,
      response_format: jsonMode ? { type: "json_object" } : undefined
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `Groq API returned error status ${response.status}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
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
  'yourself', 'yourselves', 'explain', 'what', 'define', 'meaning', 'difference'
]);

/**
 * Extracts clean, searchable keyword tags from a query string.
 */
function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, '') // Strip punctuation
    .split(/\s+/)
    .filter(word => word.length > 2 && !STOP_WORDS.has(word));
}

// Prefetched static academic FAQs for instant offline-grade seeding
const SEEDED_FAQS = [
  {
    query: "what is a queue in data structures",
    type: "chat",
    tags: ["queue", "data", "structures", "fifo", "linear"],
    answer: "A **Queue** is a linear data structure that follows the **FIFO (First In, First Out)** principle. The item that is inserted first is the one that is removed first. Common operations include **enqueue** (insertion at the rear) and **dequeue** (removal from the front). Applications include printer spooling, CPU task scheduling, and breadth-first search (BFS)."
  },
  {
    query: "explain binary search algorithm",
    type: "chat",
    tags: ["binary", "search", "algorithm", "divide", "conquer", "sorted"],
    answer: "**Binary Search** is an efficient divide-and-conquer search algorithm used to find the position of a target value within a **sorted array**. It works by repeatedly dividing the search interval in half. Its time complexity is **O(log n)**, making it vastly superior to linear search (O(n)) for large datasets."
  },
  {
    query: "what is the difference between sql and nosql",
    type: "chat",
    tags: ["sql", "nosql", "databases", "relational", "difference", "schema"],
    answer: "The primary differences between SQL and NoSQL are:\n\n1. **Structure**: **SQL** databases are relational, table-based, and enforce a strict schema. **NoSQL** databases are non-relational, document-based, key-value, graph, or wide-column, and support dynamic schemas.\n2. **Scaling**: SQL databases scale vertically (adding more CPU/RAM to a server), whereas NoSQL scales horizontally (sharding across multiple servers).\n3. **Transactions**: SQL databases are highly ACID-compliant (Atomicity, Consistency, Isolation, Durability), while NoSQL databases prioritize high availability and partition tolerance (BASE properties)."
  }
];

/**
 * Automatically seeds sample FAQs into the Firestore cache on first miss
 */
async function seedCacheIfEmpty() {
  try {
    const { db } = await import('@/lib/firebase');
    const { collection, getDocs, addDoc, serverTimestamp } = await import('firebase/firestore');
    
    const cacheRef = collection(db, 'aiCache');
    const snap = await getDocs(cacheRef);
    if (snap.empty) {
      console.log("⚡ RAG-lite: Seeding Cloud Firestore 'aiCache' with baseline FAQs...");
      for (const item of SEEDED_FAQS) {
        await addDoc(cacheRef, {
          ...item,
          createdAt: serverTimestamp()
        });
      }
      console.log("⚡ RAG-lite: Seeding completed successfully.");
    }
  } catch (error: any) {
    console.warn("⚡ RAG-lite Warning: Failed to seed AI Cache:", error.message || error);
  }
}

/**
 * Searches the RAG-lite FAQ cache using keyword overlap and Jaccard similarity
 */
async function searchCache(queryText: string, cacheType: 'chat' | 'summary'): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const keywords = extractKeywords(queryText);
  const normalizedQuery = queryText.toLowerCase().trim();
  console.log(`🔍 RAG-lite Cache Lookup (${cacheType}): Sanitized Keywords ->`, keywords);
  if (keywords.length === 0) {
    console.log(`🔍 RAG-lite: Query contains only conversational or stop words. Bypassing ${cacheType} cache search.`);
    return null;
  }

  try {
    const { db } = await import('@/lib/firebase');
    const { collection, query, where, getDocs, limit } = await import('firebase/firestore');

    // Make sure sample data is preloaded
    await seedCacheIfEmpty();

    // 1. Direct Case-Insensitive Exact Substring/Exact Match Check FIRST (100% Reliable for repeat/exact questions)
    console.log(`🔍 RAG-lite: Checking Firestore for exact query match: "${normalizedQuery}"`);
    const exactQuery = query(
      collection(db, 'aiCache'),
      where('query', '==', normalizedQuery),
      limit(1)
    );
    const exactSnapshot = await getDocs(exactQuery);
    if (!exactSnapshot.empty) {
      const docData = exactSnapshot.docs[0].data();
      if (docData.type === cacheType) {
        console.log(`🟢 RAG-lite EXACT CACHE HIT! Query: "${normalizedQuery}"`);
        const stamp = cacheType === 'summary' 
          ? "\n\n*(⚡ Summary retrieved instantly from RAG-lite Cache - Latency: <50ms)*"
          : "\n\n*(⚡ Answer retrieved from RAG-lite Cache - Latency: <50ms)*";
        return docData.answer + stamp;
      }
    }

    // 2. Exact Match Miss -> Check Firestore compound overlapping tag similarity (Fuzzy Jaccard Match)
    console.log(`🔍 RAG-lite: Checking Firestore database index for overlapping tags (type: ${cacheType})...`);
    const queryKeywords = keywords.slice(0, 10);
    
    // Query based on tags, and filter by type client-side to avoid compound index requirements
    const q = query(
      collection(db, 'aiCache'),
      where('tags', 'array-contains-any', queryKeywords),
      limit(20)
    );

    const querySnapshot = await getDocs(q);
    let bestMatch: any = null;

    querySnapshot.forEach((doc) => {
      const data = doc.data();
      
      // Filter by cacheType client-side to avoid complex indexes
      if (data.type !== cacheType) return;

      const docTags = data.tags || [];
      
      // Fuzzy substring tag match (handles 'linklist' matching 'linked' or 'list' and pluralization variations)
      const intersection = keywords.filter(tag => 
        docTags.some((docTag: string) => docTag.includes(tag) || tag.includes(docTag))
      ).length;
      
      const union = new Set([...keywords, ...docTags]).size;
      const score = union > 0 ? intersection / union : 0;

      console.log(`  - Candidate matched: "${data.query.substring(0, 40)}..." | Fuzzy Tag Overlap Score: ${(score * 100).toFixed(1)}%`);

      // Match accepted only if similarity threshold is >= 30%
      if (score >= 0.3) {
        if (!bestMatch || score > bestMatch.score) {
          bestMatch = { answer: data.answer, score, query: data.query };
        }
      }
    });

    if (bestMatch) {
      console.log(`🟢 RAG-lite CACHE HIT! Best fuzzy ${cacheType} match: "${bestMatch.query.substring(0, 40)}..." | Similarity: ${(bestMatch.score * 100).toFixed(1)}%`);
      const stamp = cacheType === 'summary' 
        ? "\n\n*(⚡ Summary retrieved instantly from RAG-lite Cache - Latency: <50ms)*"
        : "\n\n*(⚡ Answer retrieved from RAG-lite Cache - Latency: <50ms)*";
      return bestMatch.answer + stamp;
    } else {
      console.log(`🟡 RAG-lite: Cache miss. No matching ${cacheType} documents satisfied similarity threshold.`);
    }
  } catch (error: any) {
    console.error(`🔴 RAG-lite Error: Firestore cache lookup for ${cacheType} failed:`, error.message || error);
  }

  return null;
}

/**
 * Caches a newly generated Q&A or Summary response back in Firestore
 */
async function writeCache(queryText: string, answerText: string, cacheType: 'chat' | 'summary') {
  if (typeof window === 'undefined') return;

  const keywords = extractKeywords(queryText);
  const normalizedQuery = queryText.toLowerCase().trim();
  if (keywords.length === 0 || !answerText) return;

  // Strip cached notice before writing back to avoid double indicators
  const cleanAnswer = answerText.split("\n\n*(⚡")[0];

  try {
    const { db } = await import('@/lib/firebase');
    const { collection, query, where, getDocs, addDoc, limit, serverTimestamp } = await import('firebase/firestore');

    // 1. Guard against duplicate collection insertions
    const duplicateQuery = query(
      collection(db, 'aiCache'),
      where('query', '==', normalizedQuery),
      limit(1)
    );
    const dupSnapshot = await getDocs(duplicateQuery);
    if (!dupSnapshot.empty) {
      const dupDoc = dupSnapshot.docs[0].data();
      if (dupDoc.type === cacheType) {
        console.log(`💾 RAG-lite: Exact matching ${cacheType} document already exists. Bypassing duplicate write.`);
        return;
      }
    }

    console.log(`💾 RAG-lite Ingestion: Caching new ${cacheType} entry: "${queryText.substring(0, 60)}..."`);
    const cacheRef = collection(db, 'aiCache');
    await addDoc(cacheRef, {
      query: normalizedQuery,
      type: cacheType,
      tags: keywords,
      answer: cleanAnswer,
      createdAt: serverTimestamp()
    });
    console.log(`🟢 RAG-lite: Successfully cached new ${cacheType} in Cloud Firestore!`);
  } catch (error: any) {
    console.error(`🔴 RAG-lite Error: Failed to write to AI Cache collection (${cacheType}):`, error.message || error);
  }
}

// ==========================================
// 🚀 UNIFIED AI GENERATOR WITH CACHE SYSTEM
// ==========================================

/**
 * Executes an AI operation with an intelligent RAG-lite caching layer.
 * Automatically attempts to route via secure Server API first, falling back to Browser Groq direct fetches if route is 404.
 */
export const generateAI = async (payload: {
  type: string;
  text?: string;
  history?: { role: string; text: string }[];
  message?: string;
  subject?: string;
  daysRemaining?: number;
  branch?: string;
  semester?: string;
  syllabusText?: string;
  pyqText?: string;
  base64Data?: string;
  mimeType?: string;
  systemInstruction?: string;
}) => {
  const { type, message, text } = payload;

  // 1. RAG-lite Cache check (exclusively for student study questions and summaries)
  if (type === 'chat' && message) {
    const cachedResponse = await searchCache(message, 'chat');
    if (cachedResponse) {
      return cachedResponse;
    }
  } else if (type === 'summary' && text) {
    const cachedResponse = await searchCache(text, 'summary');
    if (cachedResponse) {
      return cachedResponse;
    }
  }

  // 2. Cache Miss: Execute core AI generation
  console.log(`✨ RAG-lite: Dispatching live ${type} query to Groq LPU completion engine...`);
  const result = await executeCoreAI(payload);

  // 3. Cache the newly compiled answer back in Firestore
  if (type === 'chat' && message && result) {
    await writeCache(message, result, 'chat');
  } else if (type === 'summary' && text && result) {
    await writeCache(text, result, 'summary');
  }

  return result;
};

/**
 * Core AI Generation executor (Server fetch with client fallback)
 */
async function executeCoreAI(payload: {
  type: string;
  text?: string;
  history?: { role: string; text: string }[];
  message?: string;
  subject?: string;
  daysRemaining?: number;
  branch?: string;
  semester?: string;
  syllabusText?: string;
  pyqText?: string;
  base64Data?: string;
  mimeType?: string;
  systemInstruction?: string;
}) {
  // 1. Try secure Server-Side Node API handler first
  try {
    const response = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (response.ok) {
      const data = await response.json();
      return data.result;
    }
    
    // If not a 404 (e.g., 500 error or validation error), throw directly
    if (response.status !== 404) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || `Server returned error status ${response.status}`);
    }
  } catch (serverError: any) {
    console.warn("Secure API route failed or returned 404. Falling back to browser-side Groq API.", serverError);
  }

  // 2. Browser-Side Fallback Execution (classic static web hosting fallback)
  const { type, text, history, message, subject, daysRemaining, branch, semester, syllabusText, pyqText, systemInstruction } = payload;
  
  if (type === 'summary') {
    const prompt = `You are an academic assistant. Please provide a concise, structured summary of the following student notes. Use bullet points and highlight key concepts: \n\n ${text}`;
    return await generateBrowserWithGroq(prompt, "You are a helpful academic assistant.", false);
  }

  if (type === 'flashcards') {
    const prompt = `You are an academic flashcard generator. Given the following study material, generate a set of exactly 6-8 high-quality study flashcards.
    Each flashcard must have a concise 'front' (question/concept/term) and a clear, descriptive 'back' (answer/definition/explanation).
    
    Return ONLY a JSON array of objects with the exact schema:
    [
      { "front": "Question or Term", "back": "Answer or Definition" }
    ]
    
    Study material:
    ${text}`;
    const responseText = await generateBrowserWithGroq(prompt, "You are a helpful academic assistant.", true);
    return JSON.parse(responseText);
  }

  if (type === 'quiz') {
    const prompt = `You are an academic exam generator. Given the following study material, generate a set of exactly 5 high-quality multiple choice questions (MCQs) to test a student's knowledge.
    Each question must have exactly 4 choices, a correct choice index (0 to 3), and a clear rationale explanation.
    
    Return ONLY a JSON array of objects with the exact schema:
    [
      {
        "question": "Question text here?",
        "choices": ["Choice A", "Choice B", "Choice C", "Choice D"],
        "correctIndex": 0,
        "rationale": "Explanation of why Choice A is correct."
      }
    ]
    
    Study material:
    ${text}`;
    const responseText = await generateBrowserWithGroq(prompt, "You are a helpful academic assistant.", true);
    return JSON.parse(responseText);
  }

  if (type === 'blueprint') {
    const prompt = `You are an academic exam blueprint engineer. Given a Course Syllabus and a set of Previous Year Questions (PYQs), perform a detailed comparative mapping.
    1. Identify units or chapters of the syllabus.
    2. Map the PYQs to these units and calculate the frequency (how many times questions from this unit were asked).
    3. Group chapters into priority tiers: "MUST STUDY" (frequency >= 3 or highly critical), "RECOMMENDED" (frequency 1-2), and "SUPPLEMENTARY" (frequency 0).
    4. Estimate the expected marks weightage percentage for each chapter/unit (make sure the sum matches 100%).
    5. Formulate exactly 3-4 high-probability predicted questions with detailed model answers for the highest priority units.
    
    Return ONLY a JSON object with the exact schema:
    {
      "subject": "Subject Name",
      "units": [
        {
          "unitNumber": 1,
          "title": "Unit Title or Chapter Name",
          "priority": "MUST STUDY" | "RECOMMENDED" | "SUPPLEMENTARY",
          "frequencyCount": 5,
          "estimatedWeightage": 35,
          "keyFocusConcepts": ["Concept A", "Concept B"]
        }
      ],
      "predictions": [
        {
          "id": "pred_1",
          "question": "Predicted exam question text?",
          "estimatedMarks": 10,
          "unit": "Unit Title or Number",
          "modelAnswer": "Detailed step-by-step master solution explaining key points needed to score full marks."
        }
      ],
      "markingSchemeInsights": [
        "Insight 1 (e.g. Chapter 1 focus is heavily on long-form derivation)",
        "Insight 2 (e.g. MCQs are mostly from unit 3)"
      ]
    }
    
    Syllabus Material:
    ${syllabusText}
    
    Previous Year Questions (PYQs):
    ${pyqText}`;
    const responseText = await generateBrowserWithGroq(prompt, "You are an academic exam blueprint engineer.", true);
    return JSON.parse(responseText);
  }

  if (type === 'catch-up') {
    const prompt = `You are a study group summary bot. Given the following chat log between students in their study circle, provide a concise, high-impact 5-second bulleted summary (exactly 3-4 bullet points) to help a student "catch up" on the revision discussion and any files/notes shared. Use bold text for key keywords.
    
    Study chat logs:
    ${text}`;
    return await generateBrowserWithGroq(prompt, "You are a helpful academic assistant.", false);
  }

  if (type === 'chat') {
    const messages = [
      { role: "system", content: systemInstruction || "You are a helpful academic assistant." },
      ...(history || []).map((m: any) => ({
        role: m.role === 'model' || m.role === 'assistant' ? 'assistant' : 'user',
        content: m.text || m.content || ""
      })),
      { role: "user", content: message }
    ];

    const apiKey = getBrowserGroqApiKey();
    if (!apiKey) {
      throw new Error("NEXT_PUBLIC_GROQ_API_KEY is missing. Please set it in your .env.local or deployment environment.");
    }

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages,
        temperature: 0.5
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Groq API returned error status ${response.status}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  if (type === 'planner') {
    const prompt = `You are an academic study scheduler. Create a day-by-day revision study plan for the subject "${subject}" which is in the "${branch}" curriculum for semester "${semester}".
    There are exactly ${daysRemaining} days remaining until the exam. Please distribute standard course topics, revision tasks, and practice exercises evenly across these ${daysRemaining} days.
    
    Each day must have a daily 'title' (focus topic) and a list of 'tasks' (specific actionable study/practice items for that day).
    
    Return ONLY a JSON array of objects with the exact schema:
    [
      {
        "day": 1,
        "title": "Day 1 focus area",
        "tasks": ["Read Chapter 1", "Solve 5 practice equations", "Review flashcards"]
      }
    ]`;
    const responseText = await generateBrowserWithGroq(prompt, "You are an academic study scheduler.", true);
    return JSON.parse(responseText);
  }

  if (type === 'ocr') {
    throw new Error("OCR type is no longer handled via browser API. Use client-side WASM extractTextFromPDF or extractTextFromImage.");
  }

  throw new Error(`Unsupported generation type: ${type}`);
}
