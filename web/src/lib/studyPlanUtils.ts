/**
 * Normalizes a subject or plan name into a deterministic Firestore document ID slug.
 */
export function sanitizePlanDocId(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'study_plan'
  );
}

/**
 * Parses `YYYY-MM-DD` (or ISO strings starting with `YYYY-MM-DD`) in local midnight time
 * so UTC offsets never shift the calendar date backward or forward by a day.
 */
export function parseLocalDateString(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const match = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const localDate = new Date(year, month - 1, day);
    if (
      localDate.getFullYear() === year &&
      localDate.getMonth() === month - 1 &&
      localDate.getDate() === day
    ) {
      return localDate;
    }
    return null;
  }

  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Returns the whole number of local calendar days from today until `examDate`
 * (negative when expired, 0 when today).
 */
export function getLocalDaysRemaining(examDate?: string): number | null {
  const target = parseLocalDateString(examDate);
  if (!target) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}
