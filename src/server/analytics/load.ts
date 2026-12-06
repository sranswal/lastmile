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
