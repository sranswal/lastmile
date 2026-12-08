/*
 * Precomputes the public demonstration's Sandbox scenarios. Guests cannot run scenarios on the
 * serverless deployment, so each preset is run once here through the real Sandbox engine on the
 * exact guest network (the Aaranya dataset at its reference time) and the results are stored with
 * everything needed to reproduce them. Run with: pnpm showcase:scenarios
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_POLICY } from "../src/domain/policy";
import {
  DATASET_ID,
  DATASET_REFERENCE_AT,
  DATASET_REFERENCE_DATE,
  DATASET_SEED,
  DATASET_VERSION,
} from "../src/seed/aaranya";
import { fingerprint, runSandbox } from "../src/server/analytics/sandbox";
import { PRESETS } from "../src/server/analytics/sandbox-presets";
import { simulatedRecords } from "../src/seed/memory";
import { AARANYA } from "../src/seed/aaranya";

/** Hash of the engine source the results depend on: the domain engines and the Sandbox. */
function engineHash(): string {
  const h = createHash("sha256");
  const files = [
    ...readdirSync("src/domain").map((f) => join("src/domain", f)),
    ...["sandbox.ts", "plan.ts", "procurement.ts", "network.ts"].map((f) =>
      join("src/server/analytics", f),
    ),
    "src/seed/generate.ts",
    "src/seed/aaranya.ts",
  ].sort();
  for (const f of files) h.update(f).update(readFileSync(f).toString().replace(/\r\n/g, "\n"));
  return h.digest("hex").slice(0, 16);
}

const records = simulatedRecords(
  DATASET_SEED,
  DATASET_REFERENCE_DATE,
  new Date(DATASET_REFERENCE_AT),
  "guest",
  AARANYA,
);
const inputFingerprint = fingerprint(records);
const scenarios = PRESETS.map((p) => {
  const scenario = { ...p.scenario, compareAllocation: true };
  const started = Date.now();
  const result = runSandbox(records, scenario, DEFAULT_POLICY);
  console.log(`${p.id}: ${Date.now() - started} ms`);
  return { id: p.id, title: p.title, description: p.description, result };
});

const out = {
  kind: "lastmile.precomputed-scenarios",
  dataset: {
    id: DATASET_ID,
    version: DATASET_VERSION,
    seed: DATASET_SEED,
    referenceAt: DATASET_REFERENCE_AT,
  },
  policyVersion: DEFAULT_POLICY.version,
  engine: engineHash(),
  inputFingerprint,
  computedAt: new Date().toISOString().slice(0, 10),
  scenarios,
};
const path = "src/data/showcase-scenarios.json";
writeFileSync(path, JSON.stringify(out) + "\n");
console.log(
  `written ${path} (${(Buffer.byteLength(JSON.stringify(out)) / 1024).toFixed(0)} KB), fingerprint ${inputFingerprint}`,
);
