import type { NetworkRecords } from "../../src/server/analytics/network";
import { simulatedRecords } from "../../src/seed/memory";

export const ASOF = "2026-12-05";
export const NOW = new Date("2026-12-05T06:00:00Z");

/** `seed` 20260101 is the development network; other seeds give independent networks for evaluation. */
export function records(seed = 20260101): NetworkRecords {
  return simulatedRecords(seed, ASOF, NOW);
}
