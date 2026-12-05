import { db } from './firebase';
import { doc, setDoc } from 'firebase/firestore';
import { generateAI } from './aiClient';
import { parseAIJson } from './aiHelpers';
import { searchUserNoteVectors, VectorSearchMatch } from './voiceAndVector';

export interface ReActStep {
  step: number;
  thought: string;
  action: string;
  observation: string;
}

export interface DetectedActionItem {
  title: string;
  subject: string;
  dueDate: string; // YYYY-MM-DD
  type: 'homework' | 'exam' | 'revision' | 'project';
  addedToPlanner: boolean;
}

export interface EnrichedWebContext {
  topic: string;
  summary: string;
  sourceUrl?: string;
}

export interface ReActAgentResult {
  steps: ReActStep[];
  detectedSubject: string;
  lectureSummary: string;
  actionItems: DetectedActionItem[];
  enrichedContext: EnrichedWebContext[];
  relatedNotes: VectorSearchMatch[];
  calendarEventsAdded: number;
}

interface ExtractedAnalysis {
  summary?: string;
  subject?: string;
  actionItems?: Array<
    | string
    | {
        title?: string;
        subject?: string;
        dueDate?: string;
        type?: string;
      }
  >;
  missingConcepts?: string[];
}

function defaultFutureDate(daysAhead: number = 7): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeLocalDaysRemaining(dueDate: string): number {
  const parts = dueDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 7;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  return Math.max(1, Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)));
}

function sanitizePlanId(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'voice_task';
}

/**
 * Tool: Searches Wikipedia REST & DuckDuckGo Instant Answer APIs for missing academic context.
 */
async function webSearchTool(topic: string): Promise<EnrichedWebContext | null> {
  const clean = topic.trim();
  if (!clean) return null;

  try {
    let targetTitle = clean;
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
      clean
    )}&limit=1&format=json&origin=*`;
    const searchRes = await fetch(searchUrl);
    if (searchRes.ok) {
      const searchJson = (await searchRes.json()) as [string, string[]];
      if (Array.isArray(searchJson?.[1]) && searchJson[1][0]) {
        targetTitle = searchJson[1][0];
      }
    }

    const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      targetTitle.replace(/\s+/g, '_')
    )}`;
    const wikiRes = await fetch(wikiUrl);
    if (wikiRes.ok) {
      const data = (await wikiRes.json()) as {
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      if (data.extract) {
        return {
          topic: clean,
          summary: data.extract.slice(0, 420),
          sourceUrl: data.content_urls?.desktop?.page,
        };
      }
    }
  } catch {
    // Fall through to DuckDuckGo
  }

  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`;
    const ddgRes = await fetch(ddgUrl);
    if (ddgRes.ok) {
      const data = (await ddgRes.json()) as {
        AbstractText?: string;
        AbstractURL?: string;
      };
      if (data.AbstractText) {
        return {
          topic: clean,
          summary: data.AbstractText.slice(0, 420),
          sourceUrl: data.AbstractURL || undefined,
        };
      }
    }
  } catch {
    // Ignore search failure
  }

  return null;
}

/**
 * Generates an .ics calendar file download for any detected deadline/event.
 */
export function downloadIcsEvent(item: { title: string; subject: string; dueDate: string }) {
  const dateCompact = (item.dueDate || defaultFutureDate(7)).replace(/-/g, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Noteshub//Voice Study Assistant//EN',
    'BEGIN:VEVENT',
    `UID:${Date.now()}@noteshub.app`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
    `DTSTART;VALUE=DATE:${dateCompact}`,
    `SUMMARY:${item.title} (${item.subject})`,
    `DESCRIPTION:Added by Noteshub Voice Study Assistant for ${item.subject}.`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizePlanId(item.title)}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Builds a pre-filled Google Calendar event creation URL for a detected action item.
 */
export function buildGoogleCalendarUrl(item: {
  title: string;
  subject: string;
  dueDate: string;
}): string {
  const parts = (item.dueDate || defaultFutureDate(7)).split('-').map(Number);
  const start =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const fmt = (d: Date) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${item.title} (${item.subject})`,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: `Auto-detected from lecture by Noteshub Voice Assistant (${item.subject}).`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Executes the ReAct (Reason + Act) Agentic Workflow on a lecture transcript:
 * 1. Reason & extract deadlines/action items + missing concepts
 * 2. Act: search vectorized notes in Firestore
 * 3. Act: search the web for missing academic context
 * 4. Act: add deadlines directly to Firestore Study Planner / Exam Calendar
 */
export async function runVoiceReActAgent(params: {
  userId: string;
  transcript: string;
  subjectHint?: string;
  branch?: string;
  semester?: string;
  excludeNoteId?: string;
  onProgress?: (step: ReActStep) => void;
}): Promise<ReActAgentResult> {
  const { userId, transcript, subjectHint, branch = 'cse', semester = '1', excludeNoteId, onProgress } = params;
  const steps: ReActStep[] = [];

  const pushStep = (thought: string, action: string, observation: string) => {
    const step: ReActStep = { step: steps.length + 1, thought, action, observation };
    steps.push(step);
    onProgress?.(step);
  };

  // STEP 1: Reason & Extract Structured Action Items + Missing Context
  let parsed: ExtractedAnalysis = {};
  let extractionNote = '';
  try {
    const raw = await generateAI({
      type: 'voice-react',
      text: transcript,
      subject: subjectHint,
    });
    parsed = (typeof raw === 'string' ? parseAIJson(raw, false) : raw) as ExtractedAnalysis;
  } catch (extractErr) {
    console.warn('Voice ReAct JSON extraction fallback:', extractErr);
    extractionNote = ' (fallback heuristic summary used)';
    parsed = {
      summary: `### Overview\n${transcript.slice(0, 500)}`,
      subject: subjectHint || 'General',
      actionItems: [],
      missingConcepts: [],
    };
  }

  const detectedSubject = parsed.subject?.trim() || subjectHint || 'General';
  const rawItems = Array.isArray(parsed.actionItems) ? parsed.actionItems : [];
  const missingConcepts = Array.isArray(parsed.missingConcepts)
    ? parsed.missingConcepts.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 2)
    : [];

  pushStep(
    `Transcript analyzed for ${detectedSubject}. Found ${rawItems.length} deadline(s) and ${missingConcepts.length} concept(s) needing extra context.${extractionNote}`,
    'extract_action_items(transcript)',
    `Subject: ${detectedSubject}; Deadlines: ${rawItems.map((i) => (typeof i === 'string' ? i : i.title)).filter(Boolean).join(', ') || 'None'}`
  );

  // STEP 2: Vector Search across user's stored note embeddings
  const cleanSummary = (parsed.summary || transcript.slice(0, 300)).replace(/[#*`>_]/g, ' ');
  const relatedNotes = await searchUserNoteVectors(
    userId,
    `${detectedSubject} ${cleanSummary}`,
    3,
    excludeNoteId
  );

  pushStep(
    'Checking personal vectorized notes for matching syllabus context.',
    `search_notes_vectors("${detectedSubject}")`,
    relatedNotes.length > 0
      ? `Found ${relatedNotes.length} semantically related note chunk(s) (top match: ${Math.round(
          relatedNotes[0].similarity * 100
        )}%).`
      : 'No prior vectorized note chunks matched yet.'
  );

  // STEP 3: Web Search for missing concepts
  const enrichedContext: EnrichedWebContext[] = [];
  for (const concept of missingConcepts) {
    const webRes = await webSearchTool(concept);
    if (webRes) {
      enrichedContext.push(webRes);
    }
  }

  pushStep(
    missingConcepts.length > 0
      ? `Searching web references for: ${missingConcepts.join(', ')}.`
      : 'All key concepts in the lecture were self-contained.',
    missingConcepts.length > 0 ? `web_search("${missingConcepts.join(', ')}")` : 'skip_web_search()',
    enrichedContext.length > 0
      ? `Retrieved ${enrichedContext.length} verified reference summary(ies).`
      : 'No external web lookup needed.'
  );

  // STEP 4: Add detected deadlines directly to Firestore Study Planner / Calendar
  const actionItems: DetectedActionItem[] = [];
  let calendarEventsAdded = 0;

  for (const rawItem of rawItems.slice(0, 5)) {
    const item = typeof rawItem === 'string' ? { title: rawItem } : rawItem;
    const title = item.title?.trim() || `${detectedSubject} Task`;
    const itemSubject = item.subject?.trim() || detectedSubject;
    const dueDate =
      item.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)
        ? item.dueDate
        : defaultFutureDate(7);
    const type = (
      ['homework', 'exam', 'revision', 'project'].includes(item.type || '')
        ? item.type
        : 'homework'
    ) as DetectedActionItem['type'];

    let addedToPlanner = false;
    try {
      const planId = sanitizePlanId(`${itemSubject}_${title}`);
      const diffDays = computeLocalDaysRemaining(dueDate);
      await setDoc(
        doc(db, 'users', userId, 'studyPlans', planId),
        {
          subject: `${itemSubject}: ${title}`,
          subjectName: `${itemSubject}: ${title}`,
          examDate: dueDate,
          daysRemaining: diffDays,
          branch,
          semester,
          plan: [
            {
              day: 1,
              title: `Prepare ${title}`,
              tasks: [
                `Review lecture notes for ${itemSubject}`,
                `Complete ${title} before ${dueDate}`,
              ],
            },
          ],
          progress: [],
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      addedToPlanner = true;
      calendarEventsAdded++;
    } catch (err) {
      console.warn('Failed to add calendar event to studyPlans:', err);
    }

    actionItems.push({
      title,
      subject: itemSubject,
      dueDate,
      type,
      addedToPlanner,
    });
  }

  pushStep(
    actionItems.length > 0
      ? `Syncing ${actionItems.length} detected deadline(s) to Study Planner & Exam Timeline.`
      : 'No deadlines to schedule in calendar.',
    'add_calendar_event(actionItems)',
    `Added ${calendarEventsAdded} event(s) to your live Study Planner & Exam Timeline.`
  );

  return {
    steps,
    detectedSubject,
    lectureSummary: parsed.summary || transcript.slice(0, 500),
    actionItems,
    enrichedContext,
    relatedNotes,
    calendarEventsAdded,
  };
}
