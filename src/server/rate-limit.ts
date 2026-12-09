/*
 * In-process sliding-window limits. They bound load from one server instance; a deployment with
 * several instances should also limit at the edge. Keys never hold personal data beyond an
 * address or a random guest id, and old entries are pruned.
 */

const windows = new Map<string, { times: number[]; windowMs: number }>();
let calls = 0;

/** Records an attempt and returns whether it is within `max` per `windowMs`. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  if (++calls % 500 === 0) {
    for (const [k, entry] of windows)
      if (entry.times.every((t) => now - t >= entry.windowMs)) windows.delete(k);
  }
  const times = (windows.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  if (times.length >= max) {
    windows.set(key, { times, windowMs });
    return false;
  }
  times.push(now);
  windows.set(key, { times, windowMs });
  return true;
}

const work = new Map<string, { at: number; ms: number }[]>();

/**
 * A time budget for expensive synchronous work, such as scenario runs, that blocks this process
 * while it runs. `spent` records how long each run took; `withinBudget` refuses new runs while
 * the recorded time in the window exceeds `share` of the window. Because it counts measured time,
 * the limit adapts to the host: a slow, CPU-limited instance admits fewer runs.
 */
export function withinBudget(key: string, share: number, windowMs: number, now = Date.now()) {
  const runs = (work.get(key) ?? []).filter((r) => now - r.at < windowMs);
  work.set(key, runs);
  return runs.reduce((s, r) => s + r.ms, 0) < share * windowMs;
}

export function spent(key: string, ms: number, now = Date.now()) {
  (work.get(key) ?? work.set(key, []).get(key)!).push({ at: now, ms });
}

/** Runs `fn` and records its duration against `key` (or only runs it when `key` is null). */
export function measured<T>(key: string | null, fn: () => T): T {
  if (!key) return fn();
  const started = Date.now();
  try {
    return fn();
  } finally {
    spent(key, Date.now() - started);
  }
}

export const GUEST_LIMITS = {
  /** New guest sessions per client address per hour (only when a trusted address is known). */
  sessionsPerHour: 10,
  /** New guest sessions per server instance per hour, whatever their address. */
  sessionsPerHourAllAddresses: 120,
  /** Share of wall time guest scenario runs may occupy over the budget window. */
  scenarioTimeShare: 0.2,
  scenarioBudgetWindowMs: 10 * 60_000,
  /**
   * Guest scenario runs per guest per 10 minutes, and across all guests per minute. A run blocks
   * the server for about 3 s of one vCPU, so 6 a minute keeps guest scenarios near 30% of an instance.
   */
  scenariosPer10Min: 5,
  scenariosPerMinuteAllGuests: 6,
  /** Guest questions per guest per minute. Guests never reach Gemini. */
  questionsPerMinute: 10,
  /** Upper bounds for a guest scenario. */
  maxPaths: 20,
  maxHorizonDays: 28,
};
