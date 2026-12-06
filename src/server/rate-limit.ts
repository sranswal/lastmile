/*
 * In-process sliding-window limits. They bound load from one server instance; a deployment with
 * several instances should also limit at the edge. Keys never hold personal data beyond an
 * address or a random guest id, and old entries are pruned.
 */

const windows = new Map<string, number[]>();
let calls = 0;

/** Records an attempt and returns whether it is within `max` per `windowMs`. */
export function allow(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  if (++calls % 500 === 0) {
    for (const [k, times] of windows)
      if (times.every((t) => now - t >= windowMs)) windows.delete(k);
  }
  const times = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (times.length >= max) {
    windows.set(key, times);
    return false;
  }
  times.push(now);
  windows.set(key, times);
  return true;
}

export const GUEST_LIMITS = {
  /** New guest sessions per client address per hour. */
  sessionsPerHour: 10,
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
