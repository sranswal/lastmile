import Form from "next/form";
import Link from "next/link";
import { runCustomScenarioAction, runScenarioAction } from "@/app/actions/sandbox";
import { getSnapshot } from "@/server/analytics/load";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { guestScenariosEnabled } from "@/server/auth/guest";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { PRESETS } from "@/server/analytics/sandbox-presets";
import { SHOWCASE } from "@/server/analytics/showcase";
import { deploymentScenarioLimits } from "@/server/analytics/scenario-input";
import { RunButton } from "@/components/sandbox/run-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sandbox" };

export default async function SandboxPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const actor = await requireActor();
  const limits = deploymentScenarioLimits();
  const guestRunsOff = actor.guest === true && !guestScenariosEnabled();
  const runs = await getPool().query<{
    id: string;
    seq: number;
    name: string;
    created_at: Date;
    as_of: string;
    data_fingerprint: string;
  }>(
    "SELECT id, seq, name, created_at, as_of, data_fingerprint FROM simulation_run WHERE workspace = $1 ORDER BY created_at DESC LIMIT 15",
    [actor.workspace],
  );
  const snapshot = await getSnapshot();
  // The presets name simulated facilities and medicines, so they apply only to that workspace.
  const presets = actor.workspace !== "operational" && !guestRunsOff ? PRESETS : [];
  const EVENT_OPTIONS = [
    ["none", "No event"],
    ["demand_surge", "Demand surge (value: multiplier, e.g. 2)"],
    ["supplier_delay", "Supplier delay (value: days late)"],
    ["supplier_failure", "Supplier failure (orders cancelled)"],
    ["route_closure", "Route closure (all routes of the facility)"],
    ["inventory_loss", "Inventory loss (value: % of usable stock)"],
    ["expiry_emergency", "Expiry emergency (value: days until expiry)"],
    ["transfer_capacity", "Transfer capacity (value: max transfers)"],
  ];
  const control = "rounded-control border border-line bg-white px-2 py-1 text-sm";

  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Sandbox</h1>
          <p className="text-sm text-slate-600">
            Zero Stockout Mission: test crises against the network without touching operational
            records
          </p>
        </div>
        <DataStateTag state="simulated" />
      </header>
      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-control border border-critical/40 bg-critical-bg p-2 text-sm text-critical"
        >
          The scenario was not valid. Check its settings and try again.
        </p>
      ) : null}

      {actor.guest ? (
        <section aria-labelledby="showcase-heading" className="mb-8">
          <h2
            id="showcase-heading"
            className="mb-1 font-display text-lg font-semibold text-forest-900"
          >
            Precomputed scenarios
          </h2>
          <p className="mb-3 text-sm text-slate-600">
            Run in advance through the Sandbox engine on this synthetic network. Precomputed, not
            live.
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {SHOWCASE.scenarios.map((s) => {
              const base = s.result.strategies.find((x) => x.id === "baseline");
              const both = s.result.strategies.find((x) => x.id === "combined");
              return (
                <li key={s.id} className="rounded-panel border border-line bg-surface p-4">
                  <h3 className="font-display text-base font-semibold text-forest-900">
                    <Link href={`/sandbox/showcase/${s.id}`} className="underline">
                      {s.title}
                    </Link>
                  </h3>
                  <p className="text-sm text-slate-600">{s.description}</p>
                  {base && both ? (
                    <dl className="tabular mt-3 space-y-1.5 text-xs">
                      {[
                        { label: "No intervention", value: base.stockoutDays, bar: "bg-critical" },
                        {
                          label: "Redistribution then procurement",
                          value: both.stockoutDays,
                          bar: "bg-healthy",
                        },
                      ].map((r) => (
                        <div
                          key={r.label}
                          className="grid grid-cols-[9.5rem_1fr] items-center gap-2"
                        >
                          <dt className="text-slate-600">{r.label}</dt>
                          <dd className="flex items-center gap-2">
                            <span
                              aria-hidden
                              className={`h-2 rounded-full ${r.bar}`}
                              style={{
                                width: `${Math.max(2, (r.value / Math.max(1, base.stockoutDays)) * 70)}%`,
                              }}
                            />
                            <span className="font-semibold text-forest-900">
                              {r.value} stockout days
                            </span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="custom-heading" id="custom" className="mb-8">
        <h2 id="custom-heading" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Build a scenario
        </h2>
        {snapshot.pairs.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            Scenarios need facilities with stock and consumption history.{" "}
            <Link className="underline" href="/admin">
              Complete network setup
            </Link>
          </p>
        ) : guestRunsOff ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            Building and running your own scenarios is available to signed-in members on this
            deployment. As a guest, open the precomputed scenarios above to see each strategy&apos;s
            modelled outcome.
          </p>
        ) : (
          <Form
            action={actor.guest ? "/sandbox/preview" : runCustomScenarioAction}
            aria-label="Custom scenario"
            className="space-y-3 rounded-panel border border-line bg-surface p-4 text-sm"
          >
            <label className="flex max-w-md flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">Scenario name</span>
              <input
                name="name"
                maxLength={120}
                placeholder="e.g. Monsoon road closure"
                className={control}
              />
            </label>
            {[0, 1, 2].map((i) => (
              <fieldset
                key={i}
                className="grid gap-2 rounded-control border border-line p-2 sm:grid-cols-4"
              >
                <legend className="px-1 text-xs font-semibold text-slate-600">Event {i + 1}</legend>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-600">Type</span>
                  <select name={`type${i}`} defaultValue="none" className={control}>
                    {EVENT_OPTIONS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-600">Facility</span>
                  <select name={`facility${i}`} className={control}>
                    <option value="*">All facilities</option>
                    {snapshot.facilities.map((f) => (
                      <option key={f.id} value={f.code}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-600">Medicine</span>
                  <select name={`medicine${i}`} className={control}>
                    <option value="*">All medicines</option>
                    {snapshot.medicines.map((m) => (
                      <option key={m.id} value={m.code}>
                        {m.name} {m.strength}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-600">Value</span>
                  <input
                    type="number"
                    name={`value${i}`}
                    step="any"
                    min={0}
                    className={`tabular ${control}`}
                  />
                </label>
              </fieldset>
            ))}
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col">
                <span className="text-xs text-slate-600">Days</span>
                <input
                  type="number"
                  name="horizonDays"
                  min={7}
                  max={56}
                  defaultValue={28}
                  className={`tabular w-20 ${control}`}
                />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-600">Demand paths</span>
                <input
                  type="number"
                  name="paths"
                  min={1}
                  max={200}
                  defaultValue={50}
                  className={`tabular w-24 ${control}`}
                />
              </label>
              <label className="flex flex-col">
                <span className="text-xs text-slate-600">Seed</span>
                <input
                  type="number"
                  name="seed"
                  min={0}
                  defaultValue={1}
                  className={`tabular w-24 ${control}`}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" name="compareAllocation" className="size-4" />
                Also compare allocation strategies (slower)
              </label>
              <RunButton label="Run scenario" />
            </div>
            <p className="text-xs text-slate-600">
              Supplier events apply to the chosen medicine; route closures to the chosen facility.
              At least one event is required.
            </p>
          </Form>
        )}
      </section>
      {presets.length > 0 ? (
        <section aria-labelledby="presets" className="mb-8">
          <h2 id="presets" className="mb-2 font-display text-lg font-semibold text-forest-900">
            Run a scenario
          </h2>
          <p className="mb-3 text-sm text-slate-600">
            Each scenario changes an in-memory copy of current stock, orders, and routes. The
            forecasting, redistribution, and procurement engines then run on that copy, and every
            strategy is played forward over seeded demand paths. Using the same seed on the same
            records gives the same result.
          </p>
          {limits.lowered ? (
            <p className="mb-3 rounded-control border border-line bg-ivory p-2 text-xs text-slate-600">
              This deployment runs scenarios with at most {limits.maxPaths} demand paths and{" "}
              {limits.maxHorizonDays} days, because a run occupies the server while it computes.
            </p>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            {presets.map((p) => (
              <Form
                key={p.id}
                action={actor.guest ? "/sandbox/preview" : runScenarioAction}
                className="rounded-panel border border-line bg-surface p-4"
              >
                <input type="hidden" name="preset" value={p.id} />
                <h3 className="font-display text-base font-semibold text-forest-900">{p.title}</h3>
                <p className="mb-3 text-sm text-slate-600">{p.description}</p>
                <div className="flex flex-wrap items-end gap-3 text-sm">
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-600">Days</span>
                    <input
                      type="number"
                      name="horizonDays"
                      min={7}
                      max={56}
                      defaultValue={p.scenario.horizonDays}
                      className="tabular w-20 rounded-control border border-line px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-600">Demand paths</span>
                    <input
                      type="number"
                      name="paths"
                      min={1}
                      max={200}
                      defaultValue={p.scenario.paths}
                      className="tabular w-24 rounded-control border border-line px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col">
                    <span className="text-xs text-slate-600">Seed</span>
                    <input
                      type="number"
                      name="seed"
                      min={0}
                      defaultValue={p.scenario.seed}
                      className="tabular w-24 rounded-control border border-line px-2 py-1"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" name="compareAllocation" className="size-4" />
                    Also compare allocation strategies (slower)
                  </label>
                  <RunButton label="Run" />
                </div>
              </Form>
            ))}
          </div>
        </section>
      ) : null}
      {/* Guests cannot save runs, so the list of saved runs is not shown to them. */}
      <section aria-labelledby="runs" hidden={actor.guest}>
        <h2 id="runs" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Recent runs
        </h2>
        {runs.rows.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No scenarios have been run yet.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface text-sm">
            {runs.rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <Link
                  className="font-semibold text-forest-900 underline"
                  href={`/sandbox/runs/${r.id}`}
                >
                  Run {r.seq}: {r.name}
                </Link>
                <span className="tabular text-xs text-slate-600">
                  as of {r.as_of} · data {r.data_fingerprint} ·{" "}
                  {r.created_at.toISOString().slice(0, 16).replace("T", " ")} UTC
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
