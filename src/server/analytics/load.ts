import "server-only";
import { cache } from "react";
import { getPool } from "../db/pool";
import { currentWorkspace } from "../workspace";
import { loadNetworkSnapshot } from "./network";
import { planFromSnapshot } from "./plan";
import { procurementFromSnapshot } from "./procurement";
import { rescueFromSnapshot } from "./rescue";
import { scoresFromSnapshot } from "./security";
import { loadWorkspaceSettings } from "../settings/workspace";
import { loadReadiness } from "./readiness";
import { interventionsFromSnapshot } from "./interventions";
import { expiryExposure } from "./expiry";
import { networkForecastBenchmark } from "./benchmark";

/** One snapshot per request, shared by every component that renders it. Requires a signed-in member. */
export const getSnapshot = cache(async () =>
  loadNetworkSnapshot(getPool(), { workspace: await currentWorkspace() }),
);

/** Redistribution recommendations for the same snapshot. Nothing here is reserved or counted as supply. */
export const getPlan = cache(async () => planFromSnapshot(await getSnapshot()));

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
export const getSettings = cache(async () =>
  loadWorkspaceSettings(getPool(), await currentWorkspace()),
);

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
  const key = `${snapshot.asOf}:${n}:${total}`;
  const hit = benchmarkMemo.get(snapshot.workspace);
  if (hit && hit.key === key) return hit.value;
  const value = networkForecastBenchmark(snapshot);
  benchmarkMemo.set(snapshot.workspace, { key, value });
  return value;
});
