import "server-only";
import showcase from "../../data/showcase-scenarios.json";
import { guestRecords } from "./load";
import { fingerprint, type SandboxResult } from "./sandbox";

/*
 * Precomputed Sandbox results for the public demonstration (see scripts/showcase-scenarios.ts).
 * They were produced by the real Sandbox engine on the exact guest records; the stored input
 * fingerprint is compared with the current guest records so a stale file is never shown as current.
 */
export interface ShowcaseScenario {
  id: string;
  title: string;
  description: string;
  result: SandboxResult;
}

export const SHOWCASE = showcase as unknown as {
  dataset: { id: string; version: string; seed: number; referenceAt: string };
  policyVersion: string;
  engine: string;
  inputFingerprint: string;
  computedAt: string;
  scenarios: ShowcaseScenario[];
};

let current: string | null = null;
/** Whether the stored results were computed from the records guests see now. */
export function showcaseMatchesGuestRecords(): boolean {
  current ??= fingerprint(guestRecords());
  return current === SHOWCASE.inputFingerprint;
}

export const findShowcase = (id: string) => SHOWCASE.scenarios.find((s) => s.id === id) ?? null;
