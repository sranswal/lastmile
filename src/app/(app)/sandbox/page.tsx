import Link from "next/link";
import { runScenarioAction } from "@/app/actions/sandbox";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { PRESETS } from "@/server/analytics/sandbox-presets";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sandbox" };

export default async function SandboxPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const actor = await requireActor();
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
        <div className="grid gap-3 md:grid-cols-2">
          {PRESETS.map((p) => (
            <form
              key={p.id}
              action={runScenarioAction}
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
                <button
                  type="submit"
                  className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800"
                >
                  Run
                </button>
              </div>
            </form>
          ))}
        </div>
      </section>

      <section aria-labelledby="runs">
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
