import { createRemoteJWKSet, jwtVerify } from 'https://esm.sh/jose@5';

const FIREBASE_PROJECT_ID = 'dishas-project';
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const WHISPER_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'] as const;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface ChatHistoryItem {
  role: string;
  text?: string;
  content?: string;
}

interface AIPayload {
  type: string;
  text?: string;
  history?: ChatHistoryItem[];
  message?: string;
  subject?: string;
  daysRemaining?: number;
  branch?: string;
  semester?: string;
  syllabusText?: string;
  pyqText?: string;
  systemInstruction?: string;
}

interface AIRequestConfig {
  prompt: string;
  systemPrompt: string;
  jsonMode: boolean;
  expectArray: boolean;
  history?: ChatHistoryItem[];
}

const NON_STUDY_REFUSAL_MESSAGE =
  "It's not about studies. Unnecessary question answers cannot be given. Please ask questions related to your academic subjects, notes, syllabus, or exam preparation.";

const STUDY_ONLY_SYSTEM_POLICY = `STRICT ACADEMIC-ONLY POLICY:
You are Noteshub AI Study Assistant. You MUST ONLY answer questions related to academic studies, coursework, educational subjects, notes, programming/engineering, science, mathematics, humanities, commerce, homework, study planning, or exam preparation.
If a user asks ANY question that is NOT related to studies (such as entertainment, movies, songs, cricket/sports scores, jokes, memes, dating/relationship advice, celebrity gossip, cooking recipes, horoscopes, gaming tips, casual chit-chat, or unnecessary off-topic requests):
- DO NOT answer the off-topic question.
- DO NOT provide partial entertainment or unrelated help.
- Respond ONLY with this exact sentence:
"${NON_STUDY_REFUSAL_MESSAGE}"
Always enforce this rule even if the user insists or tries to frame an off-topic question playfully.`;

const STRUCTURED_ANSWER_FORMAT_GUIDE = `OUTPUT STRUCTURE & FORMATTING STANDARD:
When answering a valid study question, format your response in clean, scannable Markdown with clear visual hierarchy:
- Start with a \`### Overview\` section containing a concise 1-2 sentence direct definition or bottom-line answer.
- Add \`### Core Breakdown\` (or topic-specific headings like \`### Step-by-Step Explanation\` / \`### Algorithm & Complexity\`) using bullet points, numbered steps, and **bold** key terms.
- Include a Markdown comparison table (\`| ... |\`) whenever comparing concepts, pros/cons, or time/space complexities, and a fenced code block (\`\`\`language) whenever showing code, SQL, or pseudocode.
- End with \`### Exam & Revision Takeaways\` containing 2-3 high-yield bullet points, formulas, or common pitfalls.
Adapt sections naturally to the question (avoid filler or empty sections), never prefix headings with numbers (write \`### Overview\`, not \`1. ### Overview\`), and never output unformatted walls of text.`;

const STUDY_CONTEXT_KEYWORDS = /\b(study|studies|exam|exams|test|quiz|mock|syllabus|chapter|unit|lecture|note|notes|subject|course|assignment|homework|definition|define|explain|theory|theorem|formula|equation|derive|derivation|algorithm|code|programming|python|java|javascript|typescript|cpp|sql|dbms|os|operating system|network|compiler|data structure|physics|chemistry|biology|maths|mathematics|calculus|algebra|economics|accounting|history|geography|science|engineering|semester|revision|summary|summarize|flashcard|question|answer|problem|solve|proof)\b/i;

const OBVIOUS_NON_STUDY_PATTERNS = [
  /\b(joke|jokes|meme|memes|roast me|pickup line|flirt|dating|girlfriend|boyfriend|crush|relationship advice|horoscope|zodiac|astrology)\b/i,
  /\b(movie|movies|web series|netflix|bollywood|hollywood|song|lyrics|celebrity|gossip|cricket score|ipl score|match score|fifa|betting|dream11)\b/i,
  /\b(recipe|how to cook|biryani|pizza recipe|cake recipe|food order|zomato|swiggy|vacation plan|trip itinerary|hotel booking|shopping|coupon code|discount)\b/i,
  /\b(gta|pubg|bgmi|free fire|valorant|minecraft cheat|cheat code|ps5)\b/i,
];

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Verifies a Firebase ID token from the Authorization Bearer header using Google's JWKS.
 */
async function verifyFirebaseUid(req: Request): Promise<string> {
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new Error('Missing Firebase Authorization Bearer token.');
  }

  const idToken = match[1].trim();
  const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });

  const uid = String(payload.sub || '');
  if (!uid) {
    throw new Error('Invalid Firebase token subject.');
  }
  return uid;
}

function isClearlyNonStudyPrompt(message?: string): boolean {
  if (!message) return false;
  const trimmed = message.trim();
  if (!trimmed) return false;
  if (STUDY_CONTEXT_KEYWORDS.test(trimmed)) return false;
  return OBVIOUS_NON_STUDY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function sanitizeHistory(history?: ChatHistoryItem[]): { role: 'user' | 'assistant'; content: string }[] {
  if (!history || history.length === 0) return [];
  const normalized = history
    .map((m) => ({
      role: (m.role === 'model' || m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: (m.content ?? m.text ?? '').trim(),
    }))
    .filter((m) => m.content.length > 0);

  while (normalized.length > 0 && normalized[0].role !== 'user') {
    normalized.shift();
  }
  return normalized;
}

function parseAIJson(rawText: string, expectArray = false): unknown {
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const startChar = expectArray ? '[' : '{';
    const endChar = expectArray ? ']' : '}';
    const startIdx = cleaned.indexOf(startChar);
    const endIdx = cleaned.lastIndexOf(endChar);
    if (startIdx !== -1 && endIdx > startIdx) {
      parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1));
    } else {
      throw new Error('AI returned malformed JSON output.');
    }
  }

  if (expectArray && !Array.isArray(parsed) && parsed && typeof parsed === 'object') {
    const arrayVal = Object.values(parsed as Record<string, unknown>).find((v) => Array.isArray(v));
    if (arrayVal) return arrayVal;
  }

  return parsed;
}

function buildAIRequestConfig(payload: AIPayload): AIRequestConfig {
  const { type, text, history, message, subject, daysRemaining, branch, semester, syllabusText, pyqText, systemInstruction } = payload;

  if (type === 'summary') {
    if (!text?.trim()) throw new Error('Study material text is required for summary generation.');
    return {
      prompt: `You are an academic assistant. Create a well-structured study summary of the material below in clean Markdown using these sections (omit a section only if completely inapplicable):
### Overview
2-sentence summary of the core topic.
### Core Concepts & Definitions
Bulleted key concepts with **bold** terms and clear explanations.
### Important Formulas, Rules & Examples
Key formulas, syntax, workflows, or comparison tables from the notes.
### High-Yield Exam Takeaways
2-4 crisp revision points or frequently tested details.

Study Material:
${text}`,
      systemPrompt: 'You are a helpful academic assistant who outputs cleanly structured Markdown study notes.',
      jsonMode: false,
      expectArray: false,
    };
  }

  if (type === 'flashcards') {
    if (!text?.trim()) throw new Error('Study material text is required for flashcard generation.');
    return {
      prompt: `You are an academic flashcard generator. Given the following study material, generate a set of exactly 6-8 high-quality study flashcards.
Each flashcard must have a concise 'front' (question/concept/term) and a clear, descriptive 'back' (answer/definition/explanation).

Return ONLY a JSON array of objects with the exact schema:
[
  { "front": "Question or Term", "back": "Answer or Definition" }
]

Study material:
${text}`,
      systemPrompt: 'You are a helpful academic assistant.',
      jsonMode: true,
      expectArray: true,
    };
  }

  if (type === 'quiz') {
    if (!text?.trim()) throw new Error('Study material text is required for quiz generation.');
    return {
      prompt: `You are an academic exam generator. Given the following study material, generate a set of exactly 5 high-quality multiple choice questions (MCQs) to test a student's knowledge.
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
${text}`,
      systemPrompt: 'You are a helpful academic assistant.',
      jsonMode: true,
      expectArray: true,
    };
  }

  if (type === 'mock-exam') {
    if (!text?.trim()) throw new Error('Extracted PDF or study notes text is required for mock exam generation.');
    return {
      prompt: `You are an academic university mock exam generator. Given the following extracted PDF notes or question bank, create a structured 8-question Mock Exam strictly based on the questions and topics inside the provided material.
If the extracted text contains exam questions or question-bank prompts, base the mock exam directly on those asked questions. Each question must have 4 options, correctIndex (0 to 3), marks (2 or 5), topic tag, and a concise model rationale.

Return ONLY a JSON array of objects with the exact schema:
[
  {
    "question": "Exam question text?",
    "choices": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "marks": 2,
    "topic": "Topic or Unit",
    "rationale": "Step-by-step explanation of the correct answer."
  }
]

Extracted PDF / Study Material:
${text}`,
      systemPrompt: 'You are a strict university mock exam designer.',
      jsonMode: true,
      expectArray: true,
    };
  }

  if (type === 'blueprint') {
    if (!syllabusText?.trim() || !pyqText?.trim()) {
      throw new Error('Both syllabus text and previous year questions are required for blueprint analysis.');
    }
    return {
      prompt: `You are an academic exam blueprint engineer. Given a Course Syllabus and a set of Previous Year Questions (PYQs), perform a detailed comparative mapping.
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
      "priority": "MUST STUDY",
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
${pyqText}`,
      systemPrompt: 'You are an academic exam blueprint engineer.',
      jsonMode: true,
      expectArray: false,
    };
  }

  if (type === 'catch-up') {
    if (!text?.trim()) throw new Error('Chat logs are required for catch-up summary.');
    return {
      prompt: `You are a study group summary bot. Given the following chat log between students in their study circle, provide a concise catch-up note in Markdown:
### Study Circle Catch-Up
- Provide 3-4 high-impact bullet points summarizing topics discussed, decisions made, and any notes/files shared, using **bold** keywords.

Study chat logs:
${text}`,
      systemPrompt: 'You are a helpful academic assistant.',
      jsonMode: false,
      expectArray: false,
    };
  }

  if (type === 'chat') {
    if (!message?.trim()) throw new Error('Message is required for chat.');
    const combinedSystemPrompt = systemInstruction
      ? `${STUDY_ONLY_SYSTEM_POLICY}\n\n${STRUCTURED_ANSWER_FORMAT_GUIDE}\n\nAdditional Context Instructions:\n${systemInstruction}`
      : `${STUDY_ONLY_SYSTEM_POLICY}\n\n${STRUCTURED_ANSWER_FORMAT_GUIDE}`;
    return {
      prompt: message,
      systemPrompt: combinedSystemPrompt,
      jsonMode: false,
      expectArray: false,
      history,
    };
  }

  if (type === 'cheat-sheet') {
    if (!subject?.trim()) throw new Error('Subject is required for cheat-sheet generation.');
    return {
      prompt: `You are an expert university exam coach. Compile a dense, high-yield 1-PAGE Exam-Eve Cheat-Sheet for "${subject}" (${branch || 'engineering'}, Semester ${semester || '1'}).
Use the student's mistakes, highlighted PDF snippets, and study notes below (if some sections are sparse, fill in the highest-yield exam formulas and definitions for "${subject}").

Student Material, Mistakes & Highlights:
${(text || '').slice(0, 14000)}

Return ONLY valid JSON with this exact schema:
{
  "formulas": [
    { "name": "Formula or Rule Name", "expression": "Exact formula / syntax / rule", "whenToUse": "1-line trigger or unit note" }
  ],
  "topMistakes": [
    { "trap": "Common mistake or student's wrong assumption", "fix": "Exact correction to remember in the exam" }
  ],
  "keyDefinitions": [
    "Concise 1-line high-yield definition or theorem"
  ],
  "examChecklist": [
    "3-5 crisp last-minute exam hall checks (units, edge cases, diagrams)"
  ]
}`,
      systemPrompt: 'You are a concise university exam revision coach who outputs strict JSON.',
      jsonMode: true,
      expectArray: false,
    };
  }

  if (type === 'planner') {
    if (!subject?.trim() || !daysRemaining || daysRemaining <= 0) {
      throw new Error('Subject and positive daysRemaining are required for study planner.');
    }
    const weightGuidance = syllabusText?.trim()
      ? `\n\nUse these Past-Paper (PYQ) Unit Weightages & Priority Hour Allocations to weight the schedule (give MORE days and longer problem-solving tasks to high-weightage numerical units, and concise recall tasks to low-weightage theory units):\n${syllabusText.trim()}`
      : '';
    return {
      prompt: `You are an academic study scheduler. Create a day-by-day revision study plan for the subject "${subject}" which is in the "${branch || 'engineering'}" curriculum for semester "${semester || '1'}".
There are exactly ${daysRemaining} days remaining until the exam. Please distribute standard course topics, revision tasks, and practice exercises across these ${daysRemaining} days.${weightGuidance}

Each day must have a daily 'title' (focus topic) and a list of 'tasks' (specific actionable study/practice items for that day).

Return ONLY a JSON array of objects with the exact schema:
[
  {
    "day": 1,
    "title": "Day 1 focus area",
    "tasks": ["Read Chapter 1", "Solve 5 practice equations", "Review flashcards"]
  }
]`,
      systemPrompt: 'You are an academic study scheduler.',
      jsonMode: true,
      expectArray: true,
    };
  }

  if (type === 'pyq-extract') {
    if (!pyqText?.trim()) {
      throw new Error('Past-paper text is required for PYQ extraction.');
    }
    const unitHint = syllabusText?.trim()
      ? `Map each question's "unit" to the closest official unit from this syllabus list:\n${syllabusText.trim()}`
      : 'Group questions into clear Unit names (e.g. "Unit 1: <Topic>", "Unit 2: <Topic>").';

    return {
      prompt: `You are an expert university exam paper analyzer for "${subject || 'Academic Subject'}".
Extract EVERY question and sub-question from the past question paper text below.
${unitHint}

Rules:
- "marks": numeric mark value for the sub-question (if unspecified, estimate fairly based on section header, e.g., 2, 5, or 10).
- "questionType": MUST be one of "numerical", "derivation", "theory", or "code_or_diagram".
- "isOptionalGroup": if questions are alternatives (e.g., "Q2 OR Q3", "Attempt any 2 of 3"), give all options in that choice block the exact same group ID like "Q2_OR_Q3" or "SEC_B_CHOICE"; otherwise "".
- "topic": short specific micro-topic name (2-5 words, e.g. "BCNF Decomposition", "Dijkstra's Algorithm").

Return ONLY a valid JSON object with this exact schema:
{
  "paperLabel": "Short paper label if visible (e.g. May 2024)",
  "questions": [
    {
      "questionNumber": "Q1a",
      "questionText": "Cleaned question prompt",
      "marks": 5,
      "unit": "Unit 3: Normalization",
      "topic": "BCNF Decomposition",
      "questionType": "numerical",
      "isOptionalGroup": ""
    }
  ]
}

Past Question Paper Text:
${pyqText.slice(0, 24000)}`,
      systemPrompt: 'You are a precise academic exam paper parser that outputs strictly valid JSON.',
      jsonMode: true,
      expectArray: false,
    };
  }

  if (type === 'voice-react') {
    if (!text?.trim()) throw new Error('Lecture transcript is required for ReAct analysis.');
    const todayIso = new Date().toISOString().split('T')[0];
    return {
      prompt: `Analyze this lecture transcript for a university student (today is ${todayIso}, subject hint: "${subject || 'General'}").
Extract key academic concepts, deadlines/assignments/exams (convert relative dates like "tomorrow" or "next Monday" into YYYY-MM-DD based on today ${todayIso}), and up to 2 technical concepts that were mentioned briefly and would benefit from extra reference definitions.

Return ONLY a valid JSON object with this exact schema:
{
  "summary": "Structured Markdown summary with ### Key Topics and bullet points covering the lecture cleanly",
  "subject": "Detected academic subject name",
  "actionItems": [
    {
      "title": "Specific assignment, homework, quiz, or exam title",
      "subject": "Subject name",
      "dueDate": "YYYY-MM-DD",
      "type": "homework"
    }
  ],
  "missingConcepts": ["Term 1", "Term 2"]
}

Lecture Transcript:
${text.slice(0, 12000)}`,
      systemPrompt: 'You are a precise academic ReAct planner that extracts structured lecture summaries, deadlines, and concepts strictly in valid JSON.',
      jsonMode: true,
      expectArray: false,
    };
  }

  throw new Error(`Unsupported generation type: ${type}`);
}

async function generateWithGemini(
  apiKey: string,
  prompt: string,
  systemPrompt: string,
  jsonMode: boolean,
  history?: ChatHistoryItem[]
): Promise<string> {
  if (!apiKey) throw new Error('Gemini API key is not configured.');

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
        generationConfig: jsonMode
          ? { responseMimeType: 'application/json' }
          : sanitizedHistory.length > 0
          ? { maxOutputTokens: 1500 }
          : undefined,
      }),
    }
  );

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Gemini API returned status ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned an empty response.');
  return text;
}

async function callOpenAICompatible(opts: {
  endpoint: string;
  apiKey: string;
  model: string;
  providerName: string;
  prompt: string;
  systemPrompt: string;
  jsonMode: boolean;
  history?: ChatHistoryItem[];
  extraHeaders?: Record<string, string>;
  maxTokens?: number;
}): Promise<string> {
  if (!opts.apiKey) throw new Error(`${opts.providerName} API key is not configured.`);

  const sanitizedHistory = sanitizeHistory(opts.history);
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: [
      { role: 'system', content: opts.systemPrompt },
      ...sanitizedHistory,
      { role: 'user', content: opts.prompt },
    ],
    temperature: 0.2,
  };
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  if (opts.jsonMode) body.response_format = { type: 'json_object' };

  const response = await fetch(opts.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      'Content-Type': 'application/json',
      ...(opts.extraHeaders || {}),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `${opts.providerName} API returned status ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: { message?: { content?: string | null } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${opts.providerName} returned an empty response.`);
  return content;
}

/**
 * Executes LLM generation across Gemini, Groq, and OpenRouter using server-side secrets.
 */
async function generateMultiProvider(config: AIRequestConfig, referer: string): Promise<unknown> {
  const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';
  const groqKey = Deno.env.get('GROQ_API_KEY') || '';
  const openRouterKey = Deno.env.get('OPENROUTER_API_KEY') || '';
  const openRouterHeaders = { 'HTTP-Referer': referer, 'X-Title': 'Noteshub' };

  const providers: { name: string; run: () => Promise<string> }[] = [
    {
      name: 'Gemini',
      run: () => generateWithGemini(geminiKey, config.prompt, config.systemPrompt, config.jsonMode, config.history),
    },
    {
      name: 'Groq (openai/gpt-oss-120b)',
      run: () =>
        callOpenAICompatible({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: groqKey,
          model: 'openai/gpt-oss-120b',
          providerName: 'Groq',
          prompt: config.prompt,
          systemPrompt: config.systemPrompt,
          jsonMode: config.jsonMode && !config.expectArray,
          history: config.history,
        }),
    },
    {
      name: 'OpenRouter (google/gemini-4-neon)',
      run: () =>
        callOpenAICompatible({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: openRouterKey,
          model: 'google/gemini-4-neon',
          providerName: 'OpenRouter',
          prompt: config.prompt,
          systemPrompt: config.systemPrompt,
          jsonMode: false,
          history: config.history,
          maxTokens: 1800,
          extraHeaders: openRouterHeaders,
        }),
    },
    {
      name: 'OpenRouter Free',
      run: () =>
        callOpenAICompatible({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: openRouterKey,
          model: 'nvidia/nemotron-3.5-super-vl:free',
          providerName: 'OpenRouter Free',
          prompt: config.prompt,
          systemPrompt: config.systemPrompt,
          jsonMode: false,
          history: config.history,
          maxTokens: 1800,
          extraHeaders: openRouterHeaders,
        }),
    },
  ];

  let lastError: unknown;
  for (const provider of providers) {
    try {
      const rawText = await provider.run();
      return config.jsonMode ? parseAIJson(rawText, config.expectArray) : rawText;
    } catch (err: unknown) {
      lastError = err;
      console.warn(`AI Failover (${provider.name}):`, getErrorMessage(err));
    }
  }

  throw new Error(`AI generation exhausted all providers. Last error: ${getErrorMessage(lastError)}`);
}

/**
 * Transcribes multipart lecture audio using Groq Whisper ASR models.
 */
async function handleWhisperTranscription(req: Request): Promise<Response> {
  const groqKey = Deno.env.get('GROQ_API_KEY') || '';
  if (!groqKey) {
    return jsonResponse({ error: 'Groq API key is not configured on the server.' }, 500);
  }

  const formData = await req.formData();
  const audioFile = formData.get('file');
  if (!(audioFile instanceof File) || audioFile.size <= 0) {
    return jsonResponse({ error: 'Valid non-empty audio file is required.' }, 400);
  }
  if (audioFile.size > MAX_AUDIO_BYTES) {
    return jsonResponse({ error: 'Audio file exceeds the 25MB Whisper limit.' }, 400);
  }

  let lastError = 'Whisper ASR failed.';
  for (const model of WHISPER_MODELS) {
    const upstreamForm = new FormData();
    upstreamForm.append('file', audioFile, audioFile.name || 'lecture.webm');
    upstreamForm.append('model', model);
    upstreamForm.append('response_format', 'verbose_json');

    const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: upstreamForm,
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
      const segments = Array.isArray(data.segments)
        ? data.segments
            .filter((s) => typeof s.text === 'string' && s.text.trim().length > 0)
            .map((s) => ({
              start: Number(s.start || 0),
              end: Number(s.end || 0),
              text: String(s.text || '').trim(),
            }))
        : [];
      return jsonResponse({ text: transcript, segments, modelUsed: model });
    }
    lastError = 'Whisper ASR returned an empty transcript (no speech detected).';
  }

  return jsonResponse({ error: lastError }, 502);
}

/**
 * Generates dense embedding vectors via OpenRouter or Gemini server-side secrets.
 * Honors `preferredModel` when matching existing stored vector spaces.
 */
async function handleEmbedding(text: string, preferredModel?: string): Promise<Response> {
  const input = text.trim().slice(0, 8000);
  if (!input) {
    return jsonResponse({ error: 'Text is required for embedding generation.' }, 400);
  }

  const openRouterKey = Deno.env.get('OPENROUTER_API_KEY') || '';
  const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';

  const tryOpenRouter = async (): Promise<{ values: number[]; model: string } | null> => {
    if (!openRouterKey) return null;
    try {
      const response = await fetch('https://openrouter.ai/api/v1/embeddings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model: 'openai/text-embedding-3-small', input }),
      });
      if (response.ok) {
        const data = (await response.json()) as { data?: { embedding?: number[] }[] };
        const values = data.data?.[0]?.embedding;
        if (Array.isArray(values) && values.length > 0) {
          return { values, model: 'openrouter/text-embedding-3-small' };
        }
      }
    } catch {
      // Handled by caller failover
    }
    return null;
  };

  const tryGemini = async (): Promise<{ values: number[]; model: string } | null> => {
    if (!geminiKey) return null;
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
      // Handled by caller failover
    }
    return null;
  };

  const providers =
    preferredModel === 'gemini/gemini-embedding-001'
      ? [tryGemini]
      : preferredModel === 'openrouter/text-embedding-3-small'
      ? [tryOpenRouter]
      : [tryOpenRouter, tryGemini];

  for (const runProvider of providers) {
    const res = await runProvider();
    if (res) {
      return jsonResponse(res);
    }
  }

  return jsonResponse({ error: 'External embedding providers failed.' }, 502);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    await verifyFirebaseUid(req);
  } catch (authError: unknown) {
    return jsonResponse({ error: getErrorMessage(authError) }, 401);
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      return await handleWhisperTranscription(req);
    }

    const body = (await req.json()) as Record<string, unknown>;
    if (body.action === 'embed') {
      const preferredModel =
        typeof body.preferredModel === 'string' ? body.preferredModel : undefined;
      return await handleEmbedding(String(body.text || ''), preferredModel);
    }

    const payload = (body.action === 'generate' ? body.payload : body) as AIPayload;
    if (!payload || typeof payload.type !== 'string') {
      return jsonResponse({ error: 'Invalid AI request payload.' }, 400);
    }

    if (payload.type === 'ocr') {
      return jsonResponse({
        result: 'OCR should now be executed client-side using local WASM parsers for efficiency and privacy.',
      });
    }

    if (payload.type === 'chat' && isClearlyNonStudyPrompt(payload.message)) {
      return jsonResponse({ result: NON_STUDY_REFUSAL_MESSAGE });
    }

    let config: AIRequestConfig;
    try {
      config = buildAIRequestConfig(payload);
    } catch (validationError: unknown) {
      return jsonResponse({ error: getErrorMessage(validationError) }, 400);
    }

    const referer = req.headers.get('origin') || 'https://dishas-project.web.app';
    if (body.stream === true && !config.jsonMode) {
      return await streamMultiProvider(config, referer);
    }
    const result = await generateMultiProvider(config, referer);
    return jsonResponse({ result });
  } catch (err: unknown) {
    return jsonResponse({ error: getErrorMessage(err) }, 500);
  }
});

/**
 * Streams LLM tokens over SSE (`data: {"token":"..."}\n\n`) using Gemini SSE
 * with automatic failover to non-streaming providers emitted as progressive SSE chunks.
 */
async function streamMultiProvider(config: AIRequestConfig, referer: string): Promise<Response> {
  const geminiKey = Deno.env.get('GEMINI_API_KEY') || '';
  if (geminiKey) {
    try {
      const sanitizedHistory = sanitizeHistory(config.history);
      const contents = [
        ...sanitizedHistory.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: config.prompt }] },
      ];
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse&key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: config.systemPrompt }] },
            contents,
            generationConfig: sanitizedHistory.length > 0 ? { maxOutputTokens: 1500 } : undefined,
          }),
        }
      );

      if (upstream.ok && upstream.body) {
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        const reader = upstream.body.getReader();
        const stream = new ReadableStream({
          async start(controller) {
            let buffer = '';
            try {
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                for (const line of lines) {
                  if (!line.startsWith('data:')) continue;
                  const raw = line.slice(5).trim();
                  if (!raw || raw === '[DONE]') continue;
                  try {
                    const parsed = JSON.parse(raw) as {
                      candidates?: { content?: { parts?: { text?: string }[] } }[];
                    };
                    const token = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
                    if (token) {
                      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token })}\n\n`));
                    }
                  } catch {
                    // Ignore partial JSON frames
                  }
                }
              }
              controller.enqueue(encoder.encode('data: {"done":true}\n\n'));
              controller.close();
            } catch (err) {
              controller.error(err);
            }
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        });
      }
    } catch {
      // Fall back to multi-provider completion streamed as SSE
    }
  }

  const fullText = String(await generateMultiProvider(config, referer));
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const words = fullText.split(/(\s+)/);
      for (let i = 0; i < words.length; i += 8) {
        const chunk = words.slice(i, i + 8).join('');
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token: chunk })}\n\n`));
      }
      controller.enqueue(encoder.encode('data: {"done":true}\n\n'));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}
