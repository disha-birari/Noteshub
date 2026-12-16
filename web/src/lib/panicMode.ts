import { getLocalDaysRemaining } from './studyPlanUtils';

export interface PanicPlanInput {
  id: string;
  subject?: string;
  subjectName?: string;
  examDate?: string;
  plan?: { tasks?: string[] }[];
  progress?: string[];
}

export interface PanicCandidate {
  planId: string;
  subject: string;
  examDate: string;
  daysRemaining: number;
  completionPct: number;
  reason: string;
}

export type PanicVariant = '2h' | '1h';

export interface PanicSprintBlock {
  id: string;
  phase: 1 | 2 | 3;
  title: string;
  subtitle: string;
  durationSeconds: number;
  kind: 'cheat-sheet' | 'pyq' | 'break' | 'flashcards';
}

export const PANIC_SPRINT_BLOCKS: Record<PanicVariant, PanicSprintBlock[]> = {
  '2h': [
    {
      id: 'p1',
      phase: 1,
      title: 'Core Formula & Concept Scan',
      subtitle: 'Review your 1-page Exam-Eve Cheat-Sheet and key rules.',
      durationSeconds: 30 * 60,
      kind: 'cheat-sheet',
    },
    {
      id: 'p2a',
      phase: 2,
      title: 'Top PYQs Practice (Part 1)',
      subtitle: 'Solve highest-weightage repeated questions without notes.',
      durationSeconds: 25 * 60,
      kind: 'pyq',
    },
    {
      id: 'p2b',
      phase: 2,
      title: '5-Min Breather',
      subtitle: 'Hydrate, stretch, and reset focus.',
      durationSeconds: 5 * 60,
      kind: 'break',
    },
    {
      id: 'p2c',
      phase: 2,
      title: 'High-Weightage Numericals & Drill (Part 2)',
      subtitle: 'Lock in derivations, edge cases, and 5-mark answers.',
      durationSeconds: 30 * 60,
      kind: 'pyq',
    },
    {
      id: 'p3',
      phase: 3,
      title: 'Rapid SM-2 Flashcard Blitz',
      subtitle: 'High-forgetfulness cards sorted by lowest ease factor.',
      durationSeconds: 30 * 60,
      kind: 'flashcards',
    },
  ],
  '1h': [
    {
      id: 'm1',
      phase: 1,
      title: '15-Min Cheat-Sheet Scan',
      subtitle: 'Formulas, traps to avoid, and must-remember definitions.',
      durationSeconds: 15 * 60,
      kind: 'cheat-sheet',
    },
    {
      id: 'm2',
      phase: 2,
      title: '30-Min Top 3 PYQs Drill',
      subtitle: 'Focus strictly on the highest-yield repeated questions.',
      durationSeconds: 30 * 60,
      kind: 'pyq',
    },
    {
      id: 'm3',
      phase: 3,
      title: '15-Min Rapid Flashcard Blitz',
      subtitle: 'Quick active recall on your weakest cards.',
      durationSeconds: 15 * 60,
      kind: 'flashcards',
    },
  ],
};

export function detectPanicModeCandidate(
  plans: PanicPlanInput[],
  now: Date = new Date()
): PanicCandidate | null {
  const hour = now.getHours();
  const isLateNight = hour >= 20 || hour <= 5;

  let best: PanicCandidate | null = null;
  for (const p of plans) {
    const days = getLocalDaysRemaining(p.examDate);
    if (days === null || days < 0 || days > 2) continue;

    const totalTasks = Array.isArray(p.plan)
      ? p.plan.reduce((acc, d) => acc + (Array.isArray(d.tasks) ? d.tasks.length : 0), 0)
      : 0;
    const completed = Array.isArray(p.progress) ? p.progress.length : 0;
    const completionPct = totalTasks > 0 ? Math.round((completed / totalTasks) * 100) : 0;

    if (!isLateNight && completionPct >= 40) continue;

    const subject = String(p.subject || p.subjectName || 'Upcoming Exam');
    const reason = isLateNight
      ? `${subject} is ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in 2 days'} — switch to a calm 2-hour rescue sprint.`
      : `${subject} is within 48 hours (${completionPct}% done) — focus on high-yield rescue blocks.`;

    if (!best || days < best.daysRemaining) {
      best = {
        planId: p.id,
        subject,
        examDate: p.examDate || '',
        daysRemaining: days,
        completionPct,
        reason,
      };
    }
  }

  return best;
}
