import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { sanitizePlanDocId } from './studyPlanUtils';

export type PYQQuestionType = 'numerical' | 'derivation' | 'theory' | 'code_or_diagram';

export interface ExtractedPYQQuestion {
  id: string;
  paperName: string;
  questionNumber: string;
  questionText: string;
  marks: number;
  unit: string;
  topic: string;
  questionType: PYQQuestionType;
  isOptionalGroup: string;
}

export interface UnitWeightageStat {
  unit: string;
  totalMarks: number;
  weightagePct: number;
  numericalPct: number;
  theoryPct: number;
  dominantType: 'numerical' | 'hybrid' | 'theory';
  questionCount: number;
  sampleTopics: string[];
}

export interface RepeatedTopicStat {
  topic: string;
  unit: string;
  paperCount: number;
  totalPapers: number;
  repeatRatePct: number;
  avgMarks: number;
  dominantType: PYQQuestionType;
}

export interface PYQAnalysisRecord {
  subjectKey: string;
  subject: string;
  branch: string;
  semester: string;
  papers: string[];
  questions: ExtractedPYQQuestion[];
  unitStats: UnitWeightageStat[];
  repeatedTopics: RepeatedTopicStat[];
  top3CoveragePct: number;
  numericalOverallPct: number;
  dominantStyle: 'numerical' | 'hybrid' | 'theory';
  totalEffectiveMarks: number;
  updatedAt: string;
}

export interface UnitTimeAllocation {
  unit: string;
  weightagePct: number;
  typeMultiplier: number;
  weaknessMultiplier: number;
  allocatedHours: number;
  sessionMinutes: number;
  focusStyle: 'numerical' | 'hybrid' | 'theory';
  sampleTopics: string[];
}

const VALID_TYPES = new Set<PYQQuestionType>([
  'numerical',
  'derivation',
  'theory',
  'code_or_diagram',
]);

export function normalizeQuestionType(raw: unknown): PYQQuestionType {
  const val = String(raw || '').toLowerCase().trim() as PYQQuestionType;
  return VALID_TYPES.has(val) ? val : 'theory';
}

export function isPracticeHeavyType(qType: PYQQuestionType): boolean {
  return qType === 'numerical' || qType === 'derivation' || qType === 'code_or_diagram';
}

/**
 * Computes deterministic unit marks share, numerical-vs-theory ratios, and cross-paper
 * repeat-topic frequencies without relying on LLM arithmetic.
 * Optional choice groups (`isOptionalGroup`) within the same paper are scaled down so
 * "Attempt any 1 of 2 / OR" blocks do not double-count total marks.
 */
export function computePYQAggregation(params: {
  subject: string;
  branch: string;
  semester: string;
  papers: string[];
  questions: ExtractedPYQQuestion[];
}): PYQAnalysisRecord {
  const { subject, branch, semester, papers, questions } = params;
  const subjectKey = sanitizePlanDocId(subject);
  const cleanQuestions = questions.filter((q) => Number(q.marks) > 0);
  const totalPapers = Math.max(1, papers.length || new Set(cleanQuestions.map((q) => q.paperName)).size);

  // Count distinct sub-options per (paperName, isOptionalGroup) to normalize OR/choice blocks
  const groupCounts = new Map<string, Set<string>>();
  for (const q of cleanQuestions) {
    const grp = q.isOptionalGroup?.trim();
    if (!grp) continue;
    const key = `${q.paperName}::${grp}`;
    if (!groupCounts.has(key)) groupCounts.set(key, new Set());
    // Group by top-level question prefix (e.g., Q2a & Q2b share Q2, vs Q3a & Q3b share Q3)
    const optionRoot = (q.questionNumber || q.id).replace(/[a-z]+$/i, '').trim() || q.id;
    groupCounts.get(key)!.add(optionRoot);
  }

  const unitMap = new Map<
    string,
    {
      effectiveMarks: number;
      practiceMarks: number;
      theoryMarks: number;
      count: number;
      topics: Set<string>;
    }
  >();

  const topicMap = new Map<
    string,
    {
      displayTopic: string;
      unit: string;
      papers: Set<string>;
      totalMarks: number;
      occurrences: number;
      typeCounts: Record<PYQQuestionType, number>;
    }
  >();

  let totalEffectiveMarks = 0;
  let totalPracticeMarks = 0;

  for (const q of cleanQuestions) {
    const grp = q.isOptionalGroup?.trim();
    let weightFactor = 1;
    if (grp) {
      const optionCount = groupCounts.get(`${q.paperName}::${grp}`)?.size || 1;
      if (optionCount > 1) {
        weightFactor = 1 / optionCount;
      }
    }

    const effMarks = Math.max(0.5, Number(q.marks) * weightFactor);
    const unitName = q.unit?.trim() || 'General Topics';
    const topicName = q.topic?.trim() || 'Core Concept';
    const qType = normalizeQuestionType(q.questionType);
    const practiceHeavy = isPracticeHeavyType(qType);

    totalEffectiveMarks += effMarks;
    if (practiceHeavy) totalPracticeMarks += effMarks;

    if (!unitMap.has(unitName)) {
      unitMap.set(unitName, {
        effectiveMarks: 0,
        practiceMarks: 0,
        theoryMarks: 0,
        count: 0,
        topics: new Set(),
      });
    }
    const uEntry = unitMap.get(unitName)!;
    uEntry.effectiveMarks += effMarks;
    if (practiceHeavy) uEntry.practiceMarks += effMarks;
    else uEntry.theoryMarks += effMarks;
    uEntry.count += 1;
    uEntry.topics.add(topicName);

    const topicKey = topicName.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!topicMap.has(topicKey)) {
      topicMap.set(topicKey, {
        displayTopic: topicName,
        unit: unitName,
        papers: new Set(),
        totalMarks: 0,
        occurrences: 0,
        typeCounts: { numerical: 0, derivation: 0, theory: 0, code_or_diagram: 0 },
      });
    }
    const tEntry = topicMap.get(topicKey)!;
    tEntry.papers.add(q.paperName);
    tEntry.totalMarks += Number(q.marks);
    tEntry.occurrences += 1;
    tEntry.typeCounts[qType] += 1;
  }

  const denom = Math.max(1, totalEffectiveMarks);
  const unitStats: UnitWeightageStat[] = Array.from(unitMap.entries())
    .map(([unit, info]) => {
      const weightagePct = Math.round((info.effectiveMarks / denom) * 100);
      const unitDenom = Math.max(0.1, info.effectiveMarks);
      const numericalPct = Math.round((info.practiceMarks / unitDenom) * 100);
      const theoryPct = Math.max(0, 100 - numericalPct);
      const dominantType: 'numerical' | 'hybrid' | 'theory' =
        numericalPct >= 50 ? 'numerical' : numericalPct >= 25 ? 'hybrid' : 'theory';
      return {
        unit,
        totalMarks: Number(info.effectiveMarks.toFixed(1)),
        weightagePct,
        numericalPct,
        theoryPct,
        dominantType,
        questionCount: info.count,
        sampleTopics: Array.from(info.topics).slice(0, 4),
      };
    })
    .sort((a, b) => b.weightagePct - a.weightagePct);

  const repeatedTopics: RepeatedTopicStat[] = Array.from(topicMap.values())
    .map((t) => {
      const paperCount = t.papers.size;
      const repeatRatePct = Math.min(100, Math.round((paperCount / totalPapers) * 100));
      const dominantType = (Object.entries(t.typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        'theory') as PYQQuestionType;
      return {
        topic: t.displayTopic,
        unit: t.unit,
        paperCount,
        totalPapers,
        repeatRatePct,
        avgMarks: Number((t.totalMarks / Math.max(1, t.occurrences)).toFixed(1)),
        dominantType,
      };
    })
    .sort((a, b) => b.paperCount - a.paperCount || b.avgMarks - a.avgMarks);

  const top3CoveragePct = unitStats
    .slice(0, 3)
    .reduce((sum, u) => sum + u.weightagePct, 0);
  const numericalOverallPct = Math.round((totalPracticeMarks / denom) * 100);
  const dominantStyle: 'numerical' | 'hybrid' | 'theory' =
    numericalOverallPct >= 50 ? 'numerical' : numericalOverallPct >= 25 ? 'hybrid' : 'theory';

  return {
    subjectKey,
    subject,
    branch,
    semester,
    papers,
    questions: cleanQuestions,
    unitStats,
    repeatedTopics,
    top3CoveragePct: Math.min(100, top3CoveragePct),
    numericalOverallPct,
    dominantStyle,
    totalEffectiveMarks: Number(totalEffectiveMarks.toFixed(1)),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Distributes `totalHours` across syllabus units using:
 * UnitPriority = Weightage% * TypeMultiplier * WeaknessMultiplier
 */
export function computeUnitTimeAllocations(params: {
  unitStats: UnitWeightageStat[];
  totalHours: number;
  unitConfidenceMap?: Record<string, number>;
}): UnitTimeAllocation[] {
  const { unitStats, totalHours, unitConfidenceMap = {} } = params;
  if (unitStats.length === 0 || totalHours <= 0) return [];

  const scored = unitStats.map((u) => {
    const typeMultiplier =
      u.numericalPct >= 50 ? 1.4 : u.numericalPct >= 25 ? 1.15 : 0.9;
    const conf = unitConfidenceMap[u.unit] ?? unitConfidenceMap[u.unit.toLowerCase()];
    const weaknessMultiplier =
      typeof conf === 'number' ? (conf < 50 ? 1.3 : conf >= 75 ? 0.8 : 1.0) : 1.1;
    const priority = Math.max(0.01, (u.weightagePct / 100) * typeMultiplier * weaknessMultiplier);
    return { u, typeMultiplier, weaknessMultiplier, priority };
  });

  const totalPriority = scored.reduce((s, item) => s + item.priority, 0) || 1;

  return scored.map(({ u, typeMultiplier, weaknessMultiplier, priority }) => {
    const allocatedHours = Number(((priority / totalPriority) * totalHours).toFixed(1));
    return {
      unit: u.unit,
      weightagePct: u.weightagePct,
      typeMultiplier,
      weaknessMultiplier,
      allocatedHours,
      sessionMinutes: u.dominantType === 'numerical' ? 90 : u.dominantType === 'hybrid' ? 60 : 45,
      focusStyle: u.dominantType,
      sampleTopics: u.sampleTopics,
    };
  });
}

export async function savePYQAnalysis(userId: string, record: PYQAnalysisRecord): Promise<void> {
  await setDoc(doc(db, 'users', userId, 'pyqAnalytics', record.subjectKey), record);
}

export async function getPYQAnalysis(
  userId: string,
  subjectOrKey: string
): Promise<PYQAnalysisRecord | null> {
  const key = sanitizePlanDocId(subjectOrKey);
  const snap = await getDoc(doc(db, 'users', userId, 'pyqAnalytics', key));
  return snap.exists() ? (snap.data() as PYQAnalysisRecord) : null;
}

export async function listPYQAnalyses(userId: string): Promise<PYQAnalysisRecord[]> {
  const snap = await getDocs(collection(db, 'users', userId, 'pyqAnalytics'));
  return snap.docs.map((d) => d.data() as PYQAnalysisRecord);
}
