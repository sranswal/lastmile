import Link from "next/link";
import { notFound } from "next/navigation";
import { runScenarioAction } from "@/app/actions/sandbox";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { fmtInt, fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import type { SandboxResult, StrategyOutcome } from "@/server/analytics/sandbox";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sandbox run" };

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireActor();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { rows } = await getPool().query<{ seq: number; result: SandboxResult; created_at: Date }>(
    "SELECT seq, result, created_at FROM simulation_run WHERE id = $1 AND workspace = $2",
    [id, actor.workspace],
  );
  if (!rows[0]) notFound();
  const { seq, result: r } = rows[0];
  const { currency } = await getSettings();
  const base = r.strategies.find((s) => s.id === "baseline")!;
  const metrics: {
    label: string;
    get: (s: StrategyOutcome) => string;
    better: "lower" | "higher";
    raw: (s: StrategyOutcome) => number;
  }[] = [
    {
      label: "Unmet medicine units",
      get: (s) => fmtInt(s.unmetUnits),
      raw: (s) => s.unmetUnits,
      better: "lower",
    },
    {
      label: "Facility-medicine stockout days",
      get: (s) => s.stockoutDays.toFixed(1),
      raw: (s) => s.stockoutDays,
      better: "lower",
    },
    {
      label: "Pairs that run out",
      get: (s) => s.pairsWithStockout.toFixed(1),
      raw: (s) => s.pairsWithStockout,
      better: "lower",
    },
    {
      label: "Life-saving pairs that run out",
      get: (s) => s.tier1PairsWithStockout.toFixed(1),
      raw: (s) => s.tier1PairsWithStockout,
      better: "lower",
    },
    { label: "Demand met", get: (s) => pct(s.fillRate), raw: (s) => s.fillRate, better: "higher" },
    {
      label: "Units expired unused",
      get: (s) => fmtInt(s.expiredUnits),
      raw: (s) => s.expiredUnits,
      better: "lower",
    },
    {
      label: "Transfers (units)",
      get: (s) => `${s.transferCount} (${fmtInt(s.transferUnits)})`,
      raw: (s) => s.transferCount,
      better: "lower",
    },
    {
      label: "Transport cost (estimate)",
      get: (s) => `${fmtMoney(s.transportCost, currency)}${s.costIncomplete ? " +" : ""}`,
      raw: (s) => s.transportCost,
      better: "lower",
    },
    {
      label: "Procurement units",
      get: (s) => fmtInt(s.procurementUnits),
      raw: (s) => s.procurementUnits,
      better: "lower",
    },
    {
      label: "Procurement cost (estimate)",
      get: (s) => `${fmtMoney(s.procurementCost, currency)}${s.costIncomplete ? " +" : ""}`,
      raw: (s) => s.procurementCost,
      better: "lower",
    },
  ];

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/sandbox" className="underline">
          Sandbox
        </Link>{" "}
        / Run {seq}
      </nav>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">{r.scenario.name}</h1>
          <p className="text-sm text-slate-600">
            {r.scenario.horizonDays} days · {r.scenario.paths} demand paths · seed {r.scenario.seed}{" "}
            · starting data {r.dataFingerprint} as of {r.asOf} · policy {r.policyVersion}
          </p>
        </div>
        <DataStateTag state="simulated" />
      </header>

      <section aria-labelledby="compare" className="mb-6">
        <h2 id="compare" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Strategy comparison
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[48rem] text-left text-sm">
            <caption className="sr-only">Outcomes by strategy, mean over demand paths</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Measure
                </th>
                {r.strategies.map((s) => (
                  <th key={s.id} scope="col" className="px-3 py-2 text-right">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-line">
              {metrics.map((m) => (
                <tr key={m.label}>
                  <th scope="row" className="px-3 py-2 font-normal">
                    {m.label}
                  </th>
                  {r.strategies.map((s) => {
                    const delta = m.raw(s) - m.raw(base);
                    const improved =
                      s.id !== "baseline" && (m.better === "lower" ? delta < 0 : delta > 0);
                    return (
                      <td
                        key={s.id}
                        className={`px-3 py-2 text-right ${improved ? "font-semibold text-healthy" : ""}`}
                      >
                        {m.get(s)}
                        {improved ? (
                          <span className="sr-only"> (better than no intervention)</span>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Bold green values improve on no intervention. Mean over seeded demand paths.
          {r.strategies.some((s) => s.costIncomplete)
            ? " A + after a cost means some transfers or orders have no cost on record, so the figure is a lower bound."
            : ""}
        </p>
      </section>

      {r.allocation ? (
        <section aria-labelledby="allocation" className="mb-6">
          <h2 id="allocation" className="mb-1 font-display text-lg font-semibold text-forest-900">
            Allocation strategy comparison
          </h2>
          <p className="mb-2 text-sm text-slate-600">
            Redistribution only, over the same demand paths. Every strategy passes the same hard
            checks (donor safety stock, shelf life, routes, cold chain); only the order of shortages
            and the choice of donor differ.
          </p>
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <caption className="sr-only">
                Allocation strategies compared on redistribution
              </caption>
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Measure
                  </th>
                  {r.allocation.map((a) => (
                    <th key={a.id} scope="col" className="px-3 py-2 text-right">
                      {a.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {(
                  [
                    [
                      "Criticality-weighted unmet demand (days)",
                      (a) => a.weightedUnmetDays.toFixed(1),
                    ],
                    ["Stockout facility-medicine days", (a) => a.stockoutDays.toFixed(1)],
                    ["Expired units", (a) => fmtInt(a.expiredUnits)],
                    [
                      "Residual procurement (days of demand)",
                      (a) => a.residualProcurementDays.toFixed(1),
                    ],
                    ["Residual procurement (units)", (a) => fmtInt(a.residualProcurementUnits)],
                    ["Transfers (units)", (a) => `${a.transferCount} (${fmtInt(a.transferUnits)})`],
                    [
                      "Transport cost",
                      (a) =>
                        `${fmtMoney(a.transportCost, currency)}${a.costIncomplete ? " +" : ""}`,
                    ],
                    ["Donors made worse off", (a) => String(a.donorsHarmed)],
                    [
                      "Average share of each shortage removed",
                      (a) =>
                        a.meanServedShare === null
                          ? "n/a"
                          : `${(a.meanServedShare * 100).toFixed(1)}%`,
                    ],
                    [
                      "Lowest share removed for any shortage",
                      (a) =>
                        a.worstServedShare === null
                          ? "n/a"
                          : `${(a.worstServedShare * 100).toFixed(1)}%`,
                    ],
                  ] as [string, (a: NonNullable<SandboxResult["allocation"]>[number]) => string][]
                ).map(([label, get]) => (
                  <tr key={label}>
                    <th scope="row" className="px-3 py-2 font-normal">
                      {label}
                    </th>
                    {r.allocation!.map((a) => (
                      <td key={a.id} className="px-3 py-2 text-right">
                        {get(a)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.allocationNotes?.length ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
              {r.allocationNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {r.remainingRisks.length > 0 ? (
        <section
          aria-labelledby="risks"
          className="mb-6 rounded-panel border border-warning/40 bg-warning-bg p-4"
        >
          <h2 id="risks" className="font-display text-base font-semibold text-warning">
            Remaining risks with the combined strategy
          </h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {r.remainingRisks.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="worst" className="mb-6">
        <h2 id="worst" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Most affected medicines
        </h2>
        {r.worstPairs.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No unmet demand under this scenario.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Unmet demand by facility and medicine</caption>
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Medicine
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Facility
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Unmet, no intervention
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Unmet, combined
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Stockout days (none / combined)
                  </th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {r.worstPairs.map((w) => (
                  <tr key={`${w.facility}-${w.medicine}`}>
                    <td className="px-3 py-2">
                      {w.medicineName} <span className="text-xs text-slate-600">Tier {w.tier}</span>
                    </td>
                    <td className="px-3 py-2">{w.facilityName}</td>
                    <td className="px-3 py-2 text-right">{fmtInt(w.baselineUnmet)}</td>
                    <td className="px-3 py-2 text-right">{fmtInt(w.combinedUnmet)}</td>
                    <td className="px-3 py-2 text-right">
                      {w.baselineStockoutDays} / {w.combinedStockoutDays}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        aria-labelledby="method"
        className="rounded-panel border border-line bg-surface p-4 text-sm"
      >
        <h2 id="method" className="mb-1 font-display text-base font-semibold text-forest-900">
          How this was calculated
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-slate-600">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
          <li>
            Scenario events: {r.scenario.events.map((e) => e.type.replace(/_/g, " ")).join(", ")}.
          </li>
          <li>
            Sandbox results are never applied to operational records. Act on live recommendations in
            Lifeline and Source.
          </li>
        </ul>
        <form action={runScenarioAction} className="mt-3">
          <input type="hidden" name="scenario" value={JSON.stringify(r.scenario)} />
          <button
            type="submit"
            className="rounded-control border border-forest-900 bg-white px-4 py-2 font-semibold text-forest-900 hover:bg-forest-100"
          >
            Run again with the same inputs
          </button>
        </form>
      </section>
    </>
  );
}
