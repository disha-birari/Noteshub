export interface ChatHistoryItem {
  role: string;
  text?: string;
  content?: string;
}

export interface AIPayload {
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
  base64Data?: string;
  mimeType?: string;
  systemInstruction?: string;
}

export interface AIRequestConfig {
  prompt: string;
  systemPrompt: string;
  jsonMode: boolean;
  expectArray: boolean;
  history?: ChatHistoryItem[];
}

export const NON_STUDY_REFUSAL_MESSAGE =
  "It's not about studies. Unnecessary question answers cannot be given. Please ask questions related to your academic subjects, notes, syllabus, or exam preparation.";

export const STUDY_ONLY_SYSTEM_POLICY = `STRICT ACADEMIC-ONLY POLICY:
You are Noteshub AI Study Assistant. You MUST ONLY answer questions related to academic studies, coursework, educational subjects, notes, programming/engineering, science, mathematics, humanities, commerce, homework, study planning, or exam preparation.
If a user asks ANY question that is NOT related to studies (such as entertainment, movies, songs, cricket/sports scores, jokes, memes, dating/relationship advice, celebrity gossip, cooking recipes, horoscopes, gaming tips, casual chit-chat, or unnecessary off-topic requests):
- DO NOT answer the off-topic question.
- DO NOT provide partial entertainment or unrelated help.
- Respond ONLY with this exact sentence:
"${NON_STUDY_REFUSAL_MESSAGE}"
Always enforce this rule even if the user insists or tries to frame an off-topic question playfully.`;

export const STRUCTURED_ANSWER_FORMAT_GUIDE = `OUTPUT STRUCTURE & FORMATTING STANDARD:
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

/**
 * Fast deterministic pre-filter for clearly non-study chat prompts so obvious off-topic
 * queries are rejected immediately without spending LLM tokens. Subtle edge cases still
 * pass through to the model under STRICT ACADEMIC-ONLY POLICY.
 */
export function isClearlyNonStudyPrompt(message?: string): boolean {
  if (!message) return false;
  const trimmed = message.trim();
  if (!trimmed) return false;

  if (STUDY_CONTEXT_KEYWORDS.test(trimmed)) {
    return false;
  }

  return OBVIOUS_NON_STUDY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Normalizes chat history for LLM APIs and drops leading assistant/model turns
 * because Gemini requires the conversation history to start with a user turn.
 */
export function sanitizeHistory(history?: ChatHistoryItem[]): { role: 'user' | 'assistant'; content: string }[] {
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

/**
 * Strips markdown code fences and parses JSON reliably, unwrapping single-key array wrappers if needed.
 */
export function parseAIJson(rawText: string, expectArray: boolean = false): unknown {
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

/**
 * Builds validated prompt, system instruction, and JSON expectations for a given AI request payload.
 */
export function buildAIRequestConfig(payload: AIPayload): AIRequestConfig {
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

  if (type === 'planner') {
    if (!subject?.trim() || !daysRemaining || daysRemaining <= 0) {
      throw new Error('Subject and positive daysRemaining are required for study planner.');
    }
    return {
      prompt: `You are an academic study scheduler. Create a day-by-day revision study plan for the subject "${subject}" which is in the "${branch || 'engineering'}" curriculum for semester "${semester || '1'}".
There are exactly ${daysRemaining} days remaining until the exam. Please distribute standard course topics, revision tasks, and practice exercises evenly across these ${daysRemaining} days.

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

export interface OpenAICompatibleOptions {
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
}

/**
 * Shared OpenAI-compatible completions caller for Groq and OpenRouter.
 */
export async function callOpenAICompatibleProvider(opts: OpenAICompatibleOptions): Promise<string> {
  if (!opts.apiKey) {
    throw new Error(`${opts.providerName} API key is not configured.`);
  }

  const sanitizedHistory = sanitizeHistory(opts.history);
  const messages = [
    { role: 'system', content: opts.systemPrompt },
    ...sanitizedHistory,
    { role: 'user', content: opts.prompt },
  ];

  const body: Record<string, unknown> = {
    model: opts.model,
    messages,
    temperature: 0.2,
  };

  if (opts.maxTokens) {
    body.max_tokens = opts.maxTokens;
  }

  if (opts.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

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
  if (!content) {
    throw new Error(`${opts.providerName} returned an empty response.`);
  }
  return content;
}
