import { cache } from "react";
import { getPool } from "../db/pool";
import { currentWorkspace } from "../workspace";
import { loadNetworkSnapshot } from "./network";

/** One snapshot per request, shared by every component that renders it. */
export const getSnapshot = cache(async () =>
  loadNetworkSnapshot(getPool(), { workspace: currentWorkspace() }),
);
