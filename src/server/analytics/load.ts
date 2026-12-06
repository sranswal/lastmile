import "server-only";
import { cache } from "react";
import { getPool } from "../db/pool";
import { currentWorkspace } from "../workspace";
import { loadNetworkSnapshot } from "./network";
import { planFromSnapshot } from "./plan";

/** One snapshot per request, shared by every component that renders it. Requires a signed-in member. */
export const getSnapshot = cache(async () =>
  loadNetworkSnapshot(getPool(), { workspace: await currentWorkspace() }),
);

/** Redistribution recommendations for the same snapshot. Nothing here is reserved or counted as supply. */
export const getPlan = cache(async () => planFromSnapshot(await getSnapshot()));
