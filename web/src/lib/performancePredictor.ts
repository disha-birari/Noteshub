import { db } from './firebase';
import { doc, setDoc } from 'firebase/firestore';
import { generateAI } from './aiClient';
import { Subject } from './curriculumData';
import { sanitizePlanDocId } from './studyPlanUtils';

export interface PerformanceFeatures {
  attendance: number; // 0..100
  internal_marks: number; // 0..100
  study_hours: number; // 0..24 hrs/day
  previous_performance: number; // 0..100
  assignment_score: number; // 0..100
}

export type PerformanceFeatureKey = keyof PerformanceFeatures;

export interface FeatureContribution {
  key: PerformanceFeatureKey;
  label: string;
  value: number;
  weight: number;
  contribution: number;
}

export interface PerformancePredictionResult {
  prediction: 'Pass' | 'Fail';
  passProbability: number; // 0..1
  failProbability: number; // 0..1
  passPercent: number; // 0..100
  riskLevel: 'On Track' | 'Moderate Risk' | 'At Risk';
  logit: number;
  features: PerformanceFeatures;
  contributions: FeatureContribution[];
  recommendations: string[];
}

export interface SubjectReadinessPrediction {
  subject: Subject;
  prediction: PerformancePredictionResult;
  weakSignals: string[];
  isAtRisk: boolean;
}

export interface NoteshubTelemetryInput {
  focusMinutesLast14Days: number;
  focusSessionsLast14Days: number;
  streak: number;
  subjects: Subject[];
  overallAvgQuizOutOf5: number;
  overallPrepScore: number;
}

/**
 * Exact Scikit-Learn Pipeline parameters exported from `student-performance-prediction1/models/best_model.pkl`:
 * Pipeline(steps=[('preprocessor', Pipeline([('imputer', SimpleImputer(strategy='median')), ('scaler', StandardScaler())])),
 *                 ('model', LogisticRegression(max_iter=2000))])
 */
export const PERFORMANCE_MODEL_PARAMS = {
  featureOrder: [
    'attendance',
    'internal_marks',
    'study_hours',
    'previous_performance',
    'assignment_score',
  ] as const,
  featureLabels: {
    attendance: 'Consistency & Attendance',
    internal_marks: 'Quiz & Mock-Exam Marks',
    study_hours: 'Daily Focus Study Hours',
    previous_performance: 'Curriculum Mastery',
    assignment_score: 'Notes & Flashcard Prep',
  } satisfies Record<PerformanceFeatureKey, string>,
  medians: {
    attendance: 79.2,
    internal_marks: 62.5,
    study_hours: 3.3,
    previous_performance: 65.8,
    assignment_score: 65.8,
  } satisfies Record<PerformanceFeatureKey, number>,
  means: {
    attendance: 78.4796,
    internal_marks: 62.761300000000006,
    study_hours: 3.6161999999999996,
    previous_performance: 65.76292499999998,
    assignment_score: 65.942875,
  } satisfies Record<PerformanceFeatureKey, number>,
  scales: {
    attendance: 10.076342780989538,
    internal_marks: 13.677021690046411,
    study_hours: 1.5852831166703316,
    previous_performance: 12.206140173878678,
    assignment_score: 12.881971480886573,
  } satisfies Record<PerformanceFeatureKey, number>,
  coefficients: {
    attendance: 0.4291604799932466,
    internal_marks: 0.7031819540065667,
    study_hours: 0.28602143064840224,
    previous_performance: 0.6614521899239004,
    assignment_score: 0.3840754515952265,
  } satisfies Record<PerformanceFeatureKey, number>,
  intercept: 1.2427311261166234,
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildRecommendations(features: PerformanceFeatures): string[] {
  const recs: string[] = [];
  if (features.attendance < 75) {
    recs.push('Increase daily study consistency to maintain your streak and reduce academic risk.');
  }
  if (features.study_hours < 2) {
    recs.push('Log more Focus Space Pomodoro sessions (aim for at least 2 hrs/day).');
  }
  if (features.internal_marks < 50) {
    recs.push('Practice more PDF Study Studio quizzes and timed mock exams to lift internal marks.');
  }
  if (features.previous_performance < 50) {
    recs.push('Review low-confidence curriculum units in AI Study Workspace before exams.');
  }
  if (features.assignment_score < 50) {
    recs.push('Complete unit notes, flashcards, and syllabus blueprints to strengthen fundamentals.');
  }
  return recs;
}

/**
 * Runs exact Logistic Regression inference matching `best_model.pkl`
 * (median imputation -> Z-score standardization -> sigmoid).
 */
export function predictStudentPerformance(
  rawFeatures: Partial<PerformanceFeatures>
): PerformancePredictionResult {
  const resolved: PerformanceFeatures = {
    attendance: Number.isFinite(rawFeatures.attendance)
      ? clamp(Number(rawFeatures.attendance), 0, 100)
      : PERFORMANCE_MODEL_PARAMS.medians.attendance,
    internal_marks: Number.isFinite(rawFeatures.internal_marks)
      ? clamp(Number(rawFeatures.internal_marks), 0, 100)
      : PERFORMANCE_MODEL_PARAMS.medians.internal_marks,
    study_hours: Number.isFinite(rawFeatures.study_hours)
      ? clamp(Number(rawFeatures.study_hours), 0, 24)
      : PERFORMANCE_MODEL_PARAMS.medians.study_hours,
    previous_performance: Number.isFinite(rawFeatures.previous_performance)
      ? clamp(Number(rawFeatures.previous_performance), 0, 100)
      : PERFORMANCE_MODEL_PARAMS.medians.previous_performance,
    assignment_score: Number.isFinite(rawFeatures.assignment_score)
      ? clamp(Number(rawFeatures.assignment_score), 0, 100)
      : PERFORMANCE_MODEL_PARAMS.medians.assignment_score,
  };

  let logit = PERFORMANCE_MODEL_PARAMS.intercept;
  const contributions: FeatureContribution[] = [];

  for (const key of PERFORMANCE_MODEL_PARAMS.featureOrder) {
    const val = resolved[key];
    const zVal =
      (val - PERFORMANCE_MODEL_PARAMS.means[key]) / PERFORMANCE_MODEL_PARAMS.scales[key];
    const weight = PERFORMANCE_MODEL_PARAMS.coefficients[key];
    const contribution = weight * zVal;
    logit += contribution;
    contributions.push({
      key,
      label: PERFORMANCE_MODEL_PARAMS.featureLabels[key],
      value: Number(val.toFixed(2)),
      weight,
      contribution: Number(contribution.toFixed(4)),
    });
  }

  const passProbability = 1 / (1 + Math.exp(-logit));
  const failProbability = 1 - passProbability;
  const passPercent = Math.round(passProbability * 100);
  const prediction: 'Pass' | 'Fail' = passProbability >= 0.5 ? 'Pass' : 'Fail';
  const riskLevel: PerformancePredictionResult['riskLevel'] =
    passPercent >= 75 ? 'On Track' : passPercent >= 50 ? 'Moderate Risk' : 'At Risk';

  return {
    prediction,
    passProbability,
    failProbability,
    passPercent,
    riskLevel,
    logit,
    features: resolved,
    contributions: contributions.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)),
    recommendations: buildRecommendations(resolved),
  };
}

/**
 * Maps real Noteshub telemetry (Focus Space hours, streak, curriculum unit confidence,
 * and PDF Study Studio / Workspace quiz scores) into the 5 Logistic Regression features.
 */
export function buildNoteshubPerformanceSignals(
  telemetry: NoteshubTelemetryInput,
  subject?: Subject
): PerformanceFeatures {
  const dailyFocusHours =
    telemetry.focusMinutesLast14Days > 0
      ? Number((telemetry.focusMinutesLast14Days / (60 * 7)).toFixed(2))
      : 0;
  const studyHours = clamp(dailyFocusHours, 0, 12);

  // Consistency/attendance proxy combining active streak and Focus Space cadence
  const attendance = clamp(
    Math.round(40 + Math.min(35, telemetry.streak * 5) + Math.min(25, telemetry.focusSessionsLast14Days * 3)),
    0,
    100
  );

  if (!subject) {
    const internalMarks = clamp(Math.round((telemetry.overallAvgQuizOutOf5 / 5) * 100), 0, 100);
    const previousPerformance = clamp(Math.round(telemetry.overallPrepScore), 0, 100);

    const allUnits = telemetry.subjects.flatMap((s) => s.units);
    const assignmentScore =
      allUnits.length > 0
        ? Math.round(
            (allUnits.reduce(
              (sum, u) =>
                sum +
                (u.notesReviewed ? 0.4 : 0) +
                (u.flashcardsReviewed ? 0.4 : 0) +
                (u.blueprintsGenerated > 0 ? 0.2 : 0),
              0
            ) /
              allUnits.length) *
              100
          )
        : 0;

    return {
      attendance,
      internal_marks: internalMarks,
      study_hours: studyHours,
      previous_performance: previousPerformance,
      assignment_score: assignmentScore,
    };
  }

  const units = subject.units || [];
  const quizzedUnits = units.filter((u) => u.quizzesTaken > 0);
  const subjectQuizAvgOutOf5 =
    quizzedUnits.length > 0
      ? quizzedUnits.reduce((sum, u) => sum + u.bestQuizScore, 0) / quizzedUnits.length
      : telemetry.overallAvgQuizOutOf5;

  const internalMarks = clamp(Math.round((subjectQuizAvgOutOf5 / 5) * 100), 0, 100);
  const previousPerformance = clamp(Math.round(subject.progress || 0), 0, 100);
  const assignmentScore =
    units.length > 0
      ? Math.round(
          (units.reduce(
            (sum, u) =>
              sum +
              (u.notesReviewed ? 0.4 : 0) +
              (u.flashcardsReviewed ? 0.4 : 0) +
              (u.blueprintsGenerated > 0 ? 0.2 : 0),
            0
          ) /
            units.length) *
            100
        )
      : 0;

  return {
    attendance,
    internal_marks: internalMarks,
    study_hours: studyHours,
    previous_performance: previousPerformance,
    assignment_score: assignmentScore,
  };
}

/**
 * Evaluates all current-semester subjects and ranks highest-risk subjects first.
 */
export function predictAllSubjectsReadiness(
  telemetry: NoteshubTelemetryInput
): SubjectReadinessPrediction[] {
  return telemetry.subjects
    .map((subject) => {
      const features = buildNoteshubPerformanceSignals(telemetry, subject);
      const prediction = predictStudentPerformance(features);
      const weakSignals: string[] = [];
      if (features.internal_marks < 55) weakSignals.push('Low quiz score');
      if (features.previous_performance < 55) weakSignals.push('Low unit confidence');
      if (features.assignment_score < 50) weakSignals.push('Incomplete notes/flashcards');
      if (features.study_hours < 1.5) weakSignals.push('Low Focus hours');

      return {
        subject,
        prediction,
        weakSignals,
        isAtRisk: prediction.passPercent < 70 || prediction.prediction === 'Fail',
      };
    })
    .sort((a, b) => a.prediction.passProbability - b.prediction.passProbability);
}

interface GeneratedPlanDay {
  day: number;
  title: string;
  tasks: string[];
}

function buildLocalRecoverySchedule(subject: Subject, daysRemaining: number): GeneratedPlanDay[] {
  const weakUnits = [...subject.units].sort((a, b) => a.confidence - b.confidence);
  const schedule: GeneratedPlanDay[] = [];
  for (let d = 1; d <= daysRemaining; d++) {
    const unit = weakUnits[(d - 1) % Math.max(1, weakUnits.length)];
    const unitLabel = unit ? unit.name : subject.name;
    schedule.push({
      day: d,
      title: `Recovery Focus — ${unitLabel}`,
      tasks: [
        `Review core concepts & summary notes for ${unitLabel}`,
        `Complete 1 PDF Study Studio quiz on ${unitLabel}`,
        `Practice 25m Focus Space session on ${subject.name}`,
      ],
    });
  }
  return schedule;
}

/**
 * Auto-generates and saves a targeted AI Study Planner recovery roadmap for an at-risk subject
 * under `users/{userId}/studyPlans/recovery_{subject}`.
 */
export async function generateRecoveryPlanForSubject(params: {
  userId: string;
  branch: string;
  semester: string;
  subjectPrediction: SubjectReadinessPrediction;
  daysRemaining?: number;
}): Promise<{ planId: string; subjectLabel: string }> {
  const { userId, branch, semester, subjectPrediction, daysRemaining = 10 } = params;
  const { subject } = subjectPrediction;
  const cleanDays = Math.min(30, Math.max(3, daysRemaining));

  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + cleanDays);
  const examDate = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(targetDate.getDate()).padStart(2, '0')}`;

  let planDays: GeneratedPlanDay[] | null = null;
  try {
    const aiResult = await generateAI({
      type: 'planner',
      subject: `${subject.name} (Recovery Focus)`,
      daysRemaining: cleanDays,
      branch,
      semester,
    });
    if (Array.isArray(aiResult) && aiResult.length > 0) {
      planDays = aiResult as GeneratedPlanDay[];
    }
  } catch {
    // Graceful offline/unauthenticated fallback
  }

  if (!planDays) {
    planDays = buildLocalRecoverySchedule(subject, cleanDays);
  }

  const subjectLabel = `Recovery: ${subject.name}`;
  const planId = sanitizePlanDocId(`recovery_${subject.name}`);
  await setDoc(doc(db, 'users', userId, 'studyPlans', planId), {
    id: planId,
    subject: subjectLabel,
    subjectName: subjectLabel,
    examDate,
    daysRemaining: cleanDays,
    branch,
    semester,
    plan: planDays,
    progress: [],
    updatedAt: new Date().toISOString(),
  });

  return { planId, subjectLabel };
}
