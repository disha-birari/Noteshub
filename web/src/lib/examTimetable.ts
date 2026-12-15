import { Subject } from './curriculumData';
import {
  NoteshubTelemetryInput,
  SubjectReadinessPrediction,
  predictAllSubjectsReadiness,
} from './performancePredictor';
import { getLocalDaysRemaining, parseLocalDateString } from './studyPlanUtils';

export type SubjectNature = 'numerical' | 'hybrid' | 'theoretical';
export type ExamSlot = 'morning' | 'afternoon';
export type SessionStyle = 'morning-heavy' | 'balanced' | 'night-theory';
export type SubjectsPerDay = 1 | 2 | 3;

export interface ExamPaperConfig {
  id: string;
  subjectId?: string;
  name: string;
  code?: string;
  examDate: string; // YYYY-MM-DD
  slot: ExamSlot;
  nature: SubjectNature;
  readinessPercent: number; // 0..100
  riskLevel: 'On Track' | 'Moderate Risk' | 'At Risk';
  weakUnits: string[];
}

export interface TimetableConstraints {
  subjectsPerDay: SubjectsPerDay;
  weekdayHours: number;
  weekendHours: number;
  sessionStyle: SessionStyle;
  mvpMode?: boolean;
}

export interface TimetableBlock {
  id: string;
  paperId: string;
  subjectName: string;
  nature: SubjectNature;
  hours: number;
  timeLabel: string;
  focusHint: string;
  task: string;
  isNightBeforeLock?: boolean;
  isMvpMode?: boolean;
}

export interface TimetableDay {
  date: string; // YYYY-MM-DD
  dayIndex: number;
  isWeekend: boolean;
  totalHours: number;
  examsToday: { name: string; slot: ExamSlot }[];
  blocks: TimetableBlock[];
}

export interface MasterExamTimetable {
  id: string;
  papers: ExamPaperConfig[];
  constraints: TimetableConstraints;
  days: TimetableDay[];
  completedBlockIds: string[];
  updatedAt: string;
}

export const NATURE_WEIGHT: Record<SubjectNature, number> = {
  numerical: 1.75,
  hybrid: 1.25,
  theoretical: 1.0,
};

export const NATURE_LABEL: Record<SubjectNature, string> = {
  numerical: 'Numerical / Sums',
  hybrid: 'Hybrid',
  theoretical: 'Theoretical',
};

const NUMERICAL_KEYWORDS =
  /\b(math|mathematics|calculus|algebra|probability|statistics|physics|mechanics|thermodynamics|fluid|signal|circuit|electrical|electronics|dsa|data structure|algorithm|automata|toc|compiler|numerical|accounting|finance|econometrics|structures)\b/i;

const HYBRID_KEYWORDS =
  /\b(dbms|database|operating system|os|network|cn|architecture|coa|machine learning|ai|artificial intelligence|programming|java|python|c\+\+|javascript|web|crypto|security|cloud|iot)\b/i;

/**
 * Classifies a subject into numerical, hybrid, or theoretical based on its title.
 */
export function classifySubjectNature(subjectName: string): SubjectNature {
  if (NUMERICAL_KEYWORDS.test(subjectName)) return 'numerical';
  if (HYBRID_KEYWORDS.test(subjectName)) return 'hybrid';
  return 'theoretical';
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, offset: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + offset);
  return copy;
}

/**
 * Builds initial ExamPaperConfig items from the student's curriculum & readiness predictions.
 */
export function buildPapersFromTelemetry(
  subjects: Subject[],
  telemetry: NoteshubTelemetryInput,
  existingPapers: ExamPaperConfig[] = []
): ExamPaperConfig[] {
  const predictions: SubjectReadinessPrediction[] =
    subjects.length > 0 ? predictAllSubjectsReadiness(telemetry) : [];

  const existingByName = new Map(
    existingPapers.map((p) => [p.name.trim().toLowerCase(), p])
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return subjects.map((sub, idx) => {
    const pred = predictions.find((p) => p.subject.id === sub.id);
    const prev = existingByName.get(sub.name.trim().toLowerCase());
    const weakUnits = (sub.units || [])
      .slice()
      .sort((a, b) => a.confidence - b.confidence)
      .slice(0, 2)
      .map((u) => u.name);

    const defaultExamDate = toLocalIsoDate(addDays(today, 5 + idx * 3));

    return {
      id: prev?.id || `paper_${sub.id}`,
      subjectId: sub.id,
      name: sub.name,
      code: sub.code,
      examDate: prev?.examDate || defaultExamDate,
      slot: prev?.slot || 'morning',
      nature: prev?.nature || classifySubjectNature(sub.name),
      readinessPercent: pred ? pred.prediction.passPercent : Math.round(sub.progress || 50),
      riskLevel: pred ? pred.prediction.riskLevel : 'Moderate Risk',
      weakUnits,
    };
  });
}

function assignTimeSlotLabel(
  nature: SubjectNature,
  blockIdx: number,
  style: SessionStyle
): string {
  if (style === 'morning-heavy') {
    if (nature === 'numerical') return 'Morning Deep Work';
    if (nature === 'hybrid') return blockIdx === 0 ? 'Morning Practice' : 'Afternoon Block';
    return 'Evening / Night Recall';
  }
  if (style === 'night-theory') {
    if (nature === 'theoretical') return 'Night Recall & Flashcards';
    if (nature === 'numerical') return 'Afternoon Problem Sprint';
    return blockIdx === 0 ? 'Morning Block' : 'Evening Block';
  }
  const labels = ['Morning Session', 'Afternoon Session', 'Evening Session'];
  return labels[blockIdx % labels.length];
}

function buildBlockTask(
  paper: ExamPaperConfig,
  isNightBefore: boolean,
  dayIdx: number,
  isMvp = false
): string {
  const unitHint =
    paper.weakUnits.length > 0
      ? paper.weakUnits[dayIdx % paper.weakUnits.length]
      : 'Core High-Weightage Units';

  if (isMvp) {
    if (paper.nature === 'numerical') {
      return `80/20 Minimum Viable Pass: Drill top 20% high-yield numerical PYQs + must-know formulas on ${unitHint} (covers 80% marks).`;
    }
    return `80/20 Minimum Viable Pass: Focus strictly on top 20% repeated PYQ topics + rapid flashcards on ${unitHint} (covers 80% marks).`;
  }

  if (isNightBefore) {
    if (paper.nature === 'numerical') {
      return `Night-Before Lock: Rework key formulas, solved numericals & top PYQs for ${paper.name}.`;
    }
    return `Night-Before Lock: Rapid summary + SM-2 flashcards + past paper short notes for ${paper.name}.`;
  }

  if (paper.nature === 'numerical') {
    return `Solve 8-10 numericals / PYQ problems on ${unitHint} + formula sheet check.`;
  }
  if (paper.nature === 'hybrid') {
    return `Revise ${unitHint}: 50% concept notes + 50% diagram/problem practice & 5-mark PYQ.`;
  }
  return `Revise summary on ${unitHint} + 15 SM-2 flashcards + 1 timed 5-mark answer.`;
}

/**
 * Generates a balanced, panic-proof multi-exam timetable up to the final paper,
 * weighting numerical subjects and low-readiness papers more heavily and locking
 * the day before each paper for high-yield revision.
 */
export function buildPersonalizedExamTimetable(
  papers: ExamPaperConfig[],
  constraints: TimetableConstraints
): MasterExamTimetable {
  const validPapers = papers
    .filter((p) => p.name.trim() && (getLocalDaysRemaining(p.examDate) ?? -1) >= 0)
    .sort((a, b) => a.examDate.localeCompare(b.examDate));

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (validPapers.length === 0) {
    return {
      id: 'active',
      papers,
      constraints,
      days: [],
      completedBlockIds: [],
      updatedAt: new Date().toISOString(),
    };
  }

  const lastExamDate = parseLocalDateString(validPapers[validPapers.length - 1].examDate) || today;
  const totalSpanDays = Math.min(
    45,
    Math.max(1, Math.round((lastExamDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)) + 1)
  );

  const days: TimetableDay[] = [];
  const cumulativeHoursByPaper = new Map<string, number>();
  validPapers.forEach((p) => cumulativeHoursByPaper.set(p.id, 0));

  for (let d = 0; d < totalSpanDays; d++) {
    const curDate = addDays(today, d);
    const curIso = toLocalIsoDate(curDate);
    const tomorrowIso = toLocalIsoDate(addDays(curDate, 1));
    const dayOfWeek = curDate.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const rawHours = isWeekend ? constraints.weekendHours : constraints.weekdayHours;
    const dailyHours = Math.max(1, Math.min(16, Number(rawHours) || 4));

    const examsToday = validPapers
      .filter((p) => p.examDate === curIso)
      .map((p) => ({ name: p.name, slot: p.slot }));

    const upcomingPapers = validPapers.filter((p) => p.examDate > curIso);
    const afternoonExamToday = validPapers.filter(
      (p) => p.examDate === curIso && p.slot === 'afternoon'
    );

    const blocks: TimetableBlock[] = [];

    if (afternoonExamToday.length > 0) {
      const target = afternoonExamToday[0];
      blocks.push({
        id: `${curIso}_${target.id}_examday`,
        paperId: target.id,
        subjectName: target.name,
        nature: target.nature,
        hours: Math.min(2, dailyHours),
        timeLabel: 'Morning Quick Recap',
        focusHint: 'Same-day afternoon paper',
        task: `Light formula & key-point scan before your afternoon ${target.name} paper.`,
        isNightBeforeLock: true,
      });
    }

    const remainingHours = Math.max(
      0,
      dailyHours - blocks.reduce((acc, b) => acc + b.hours, 0)
    );

    if (upcomingPapers.length > 0 && remainingHours >= 0.5) {
      const tomorrowPapers = upcomingPapers.filter((p) => p.examDate === tomorrowIso);

      if (tomorrowPapers.length > 0) {
        const lockPaper = tomorrowPapers[0];
        const lockHours =
          constraints.subjectsPerDay === 1 || upcomingPapers.length === 1
            ? remainingHours
            : Math.max(1, Math.round(remainingHours * 0.75 * 2) / 2);

        blocks.push({
          id: `${curIso}_${lockPaper.id}_lock`,
          paperId: lockPaper.id,
          subjectName: lockPaper.name,
          nature: lockPaper.nature,
          hours: lockHours,
          timeLabel: assignTimeSlotLabel(lockPaper.nature, 0, constraints.sessionStyle),
          focusHint: 'Night-Before Exam Lock',
          task: buildBlockTask(lockPaper, true, d),
          isNightBeforeLock: true,
        });
        cumulativeHoursByPaper.set(
          lockPaper.id,
          (cumulativeHoursByPaper.get(lockPaper.id) || 0) + lockHours
        );

        const leftover = Math.round((remainingHours - lockHours) * 2) / 2;
        const secondary = upcomingPapers.find((p) => p.id !== lockPaper.id);
        if (leftover >= 0.5 && secondary) {
          blocks.push({
            id: `${curIso}_${secondary.id}_sec`,
            paperId: secondary.id,
            subjectName: secondary.name,
            nature: secondary.nature,
            hours: leftover,
            timeLabel: assignTimeSlotLabel(secondary.nature, 1, constraints.sessionStyle),
            focusHint: `${NATURE_LABEL[secondary.nature]} (${NATURE_WEIGHT[secondary.nature]}x)`,
            task: buildBlockTask(secondary, false, d),
          });
          cumulativeHoursByPaper.set(
            secondary.id,
            (cumulativeHoursByPaper.get(secondary.id) || 0) + leftover
          );
        }
      } else {
        // Score each upcoming paper by urgency, nature weight, readiness risk, and fairness
        const scored = upcomingPapers
          .map((p) => {
            const targetDate = parseLocalDateString(p.examDate) || curDate;
            const daysAway = Math.max(
              1,
              Math.round((targetDate.getTime() - curDate.getTime()) / (1000 * 60 * 60 * 24))
            );
            const natureMultiplier = NATURE_WEIGHT[p.nature];
            const riskBuffer = p.riskLevel === 'At Risk' ? 1.3 : p.riskLevel === 'Moderate Risk' ? 1.1 : 1.0;
            const riskMultiplier = (1 + Math.max(0, 100 - p.readinessPercent) / 100) * riskBuffer;
            const urgency = Math.exp(-0.18 * (daysAway - 1)) * 10;
            const studiedSoFar = cumulativeHoursByPaper.get(p.id) || 0;
            const fairnessBoost = 1 / (1 + studiedSoFar * 0.12);
            return {
              paper: p,
              daysAway,
              weight: natureMultiplier * riskMultiplier,
              score: urgency * natureMultiplier * riskMultiplier * fairnessBoost,
            };
          })
          .sort((a, b) => b.score - a.score);

        const selected = scored.slice(0, Math.min(constraints.subjectsPerDay, scored.length));
        const totalWeight = selected.reduce((acc, s) => acc + s.weight, 0) || 1;

        let allocatedSum = 0;
        selected.forEach((item, idx) => {
          const isLast = idx === selected.length - 1;
          const hours = isLast
            ? Math.max(0.5, Math.round((remainingHours - allocatedSum) * 2) / 2)
            : Math.max(0.5, Math.round(((remainingHours * item.weight) / totalWeight) * 2) / 2);
          allocatedSum += hours;

          const isMvp = Boolean(constraints.mvpMode && item.daysAway <= 3);
          const p = item.paper;
          blocks.push({
            id: `${curIso}_${p.id}_${idx}`,
            paperId: p.id,
            subjectName: p.name,
            nature: p.nature,
            hours,
            timeLabel: assignTimeSlotLabel(p.nature, idx, constraints.sessionStyle),
            focusHint: `${NATURE_LABEL[p.nature]} · ${p.riskLevel} (${p.readinessPercent}%)`,
            task: buildBlockTask(p, false, d, isMvp),
            isMvpMode: isMvp,
          });
          cumulativeHoursByPaper.set(p.id, (cumulativeHoursByPaper.get(p.id) || 0) + hours);
        });
      }
    }

    if (examsToday.length > 0 || blocks.length > 0) {
      days.push({
        date: curIso,
        dayIndex: d + 1,
        isWeekend,
        totalHours: Number(blocks.reduce((acc, b) => acc + b.hours, 0).toFixed(1)),
        examsToday,
        blocks,
      });
    }
  }

  return {
    id: 'active',
    papers: validPapers,
    constraints,
    days,
    completedBlockIds: [],
    updatedAt: new Date().toISOString(),
  };
}
