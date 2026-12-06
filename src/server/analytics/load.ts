import "server-only";
import { cache } from "react";
import { getPool } from "../db/pool";
import { currentWorkspace } from "../workspace";
import { assessRecords, loadNetworkSnapshot } from "./network";
import { DEFAULT_POLICY } from "../../domain/policy";
import { todayUtc } from "../../lib/dates";
import { simulatedRecords } from "../../seed/memory";
import { GUEST_WORKSPACE } from "../auth/guest";
import { planFromSnapshot } from "./plan";
import { procurementFromSnapshot } from "./procurement";
import { rescueFromSnapshot } from "./rescue";
import { scoresFromSnapshot } from "./security";
import { loadWorkspaceSettings } from "../settings/workspace";
import { loadReadiness } from "./readiness";
import { interventionsFromSnapshot } from "./interventions";
import { expiryExposure } from "./expiry";
import { networkForecastBenchmark } from "./benchmark";
import { fingerprint } from "./sandbox";
import type { NetworkSnapshot } from "./network";

/*
 * Plans compare several candidate allocations, so a plan is reused while the records are
 * unchanged, within a ten-minute window (deadlines are measured from when it was computed).
 * Any change to stock, orders, transfers, routes, history, or policy produces a new key.
 */
const PLAN_REUSE_MS = 10 * 60_000;
const planMemo = new Map<string, { key: string; value: ReturnType<typeof planFromSnapshot> }>();
function recordsKey(s: NetworkSnapshot): string {
  let n = 0;
  let total = 0;
  for (const list of s.records.observations.values())
    for (const o of list) {
      n++;
      total += o.quantity * (o.status === "observed" ? 1 : -1);
    }
  return [
    s.policyVersion,
    fingerprint(s.records),
    n,
    total,
    s.facilities.length,
    s.medicines.length,
    Math.floor(s.generatedAt.getTime() / PLAN_REUSE_MS),
  ].join(":");
}

/** One snapshot per request, shared by every component that renders it. Requires a signed-in member. */
/*
 * Guests see the simulated network built in memory from the seed, refreshed hourly. It never
 * touches the database, so guest activity cannot change any record and no two guests can affect
 * each other.
 */
let guestCache: { hour: number; snapshot: NetworkSnapshot } | null = null;
function guestSnapshot(): NetworkSnapshot {
  const now = new Date();
  const hour = Math.floor(now.getTime() / 3_600_000);
  if (guestCache?.hour !== hour) {
    const records = simulatedRecords(20260101, todayUtc(now), now, GUEST_WORKSPACE);
    guestCache = { hour, snapshot: assessRecords(records, DEFAULT_POLICY) };
  }
  return guestCache.snapshot;
}

export const getSnapshot = cache(async () => {
  const workspace = await currentWorkspace();
  if (workspace === GUEST_WORKSPACE) return guestSnapshot();
  return loadNetworkSnapshot(getPool(), { workspace });
});

/** Redistribution recommendations for the same snapshot. Nothing here is reserved or counted as supply. */
export const getPlan = cache(async () => {
  const snapshot = await getSnapshot();
  const key = recordsKey(snapshot);
  const hit = planMemo.get(snapshot.workspace);
  if (hit && hit.key === key) return hit.value;
  const value = planFromSnapshot(snapshot);
  planMemo.set(snapshot.workspace, { key, value });
  return value;
});

/** Procurement recommendations after proposed redistribution. Proposals and requests are never counted as supply. */
export const getProcurement = cache(async () =>
  procurementFromSnapshot(await getSnapshot(), await getPlan()),
);

/** Expiry rescue matches, starting from stock already committed by shortage proposals. */
export const getRescue = cache(async () =>
  rescueFromSnapshot(await getSnapshot(), await getPlan()),
);

/** Medicine Security Score for every facility. */
export const getScores = cache(async () => scoresFromSnapshot(await getSnapshot()));

/** The active workspace's settings, including its configured currency (or none). */
export const getSettings = cache(async () => {
  const workspace = await currentWorkspace();
  // The simulated figures are labelled USD, as in the exploration workspace.
  if (workspace === GUEST_WORKSPACE) return { workspace, currency: "USD" };
  return loadWorkspaceSettings(getPool(), workspace);
});

/** Data readiness for the active workspace, derived from records and the shared snapshot. */
export const getReadiness = cache(async () =>
  loadReadiness(getPool(), await currentWorkspace(), await getSnapshot()),
);

/** Coordinated intervention summaries for every pair at risk, keyed by facilityId|medicineId. */
export const getInterventions = cache(async () =>
  interventionsFromSnapshot(await getSnapshot(), await getPlan(), await getProcurement()),
);

/** Expiry metrics with explicit horizons, shared by Pulse, Rescue, and Briefing. */
export const getExpiry = cache(async () => expiryExposure(await getSnapshot(), await getRescue()));

/*
 * The benchmark replays every series at many origins, so it is kept in memory per workspace until
 * the consumption records or the day change. It is a pure function of those inputs.
 */
const benchmarkMemo = new Map<
  string,
  { key: string; value: ReturnType<typeof networkForecastBenchmark> }
>();

/** Rolling-origin comparison of forecast methods over every series in the workspace. */
export const getForecastBenchmark = cache(async () => {
  const snapshot = await getSnapshot();
  let n = 0;
  let total = 0;
  for (const list of snapshot.records.observations.values())
    for (const o of list) {
      n++;
      total += o.quantity * (o.status === "observed" ? 1 : -1);
    }
  const key = `${snapshot.policyVersion}:${snapshot.asOf}:${n}:${total}`;
  const hit = benchmarkMemo.get(snapshot.workspace);
  if (hit && hit.key === key) return hit.value;
  const value = networkForecastBenchmark(snapshot);
  benchmarkMemo.set(snapshot.workspace, { key, value });
  return value;
});
