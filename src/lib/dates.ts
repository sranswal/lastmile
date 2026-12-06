/** Calendar-date helpers. Dates are "YYYY-MM-DD" strings and arithmetic is done in UTC to avoid DST drift. */

const MS_PER_DAY = 86_400_000;

// Forecasting parses the same few hundred dates many times; parsed values are kept (bounded).
const parsed = new Map<string, number>();
function toUtc(date: string): number {
  const hit = parsed.get(date);
  if (hit !== undefined) return hit;
  const v = parseUtc(date);
  if (parsed.size > 20_000) parsed.clear();
  parsed.set(date, v);
  return v;
}
function parseUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

const added = new Map<string, string>();
export function addDays(date: string, days: number): string {
  const k = `${date}${days}`;
  const hit = added.get(k);
  if (hit !== undefined) return hit;
  const v = new Date(toUtc(date) + days * MS_PER_DAY).toISOString().slice(0, 10);
  if (added.size > 50_000) added.clear();
  added.set(k, v);
  return v;
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function diffDays(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / MS_PER_DAY);
}

/** 0 = Sunday ... 6 = Saturday. */
export function dayOfWeek(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
