import Link from "next/link";
import { BenchmarkTable } from "@/components/charts/benchmark-table";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { getForecastBenchmark, getSnapshot } from "@/server/analytics/load";

export const dynamic = "force-dynamic";
export const metadata = { title: "Forecast method benchmark" };

export default async function BenchmarkPage() {
  const [b, snapshot] = await Promise.all([getForecastBenchmark(), getSnapshot()]);
  const lm = b.pooled.find((m) => m.method === "lastmile");
  const best = [...b.pooled].sort((x, y) => (x.mae ?? Infinity) - (y.mae ?? Infinity))[0];
  const wins = Object.entries(b.wins).sort((x, y) => y[1] - x[1]);
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/foresight" className="underline">
          Foresight
        </Link>{" "}
        / Method benchmark
      </nav>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            Forecast method benchmark
          </h1>
          <p className="text-sm text-slate-600">
            How well simple methods and the LASTMILE estimate predicted past demand on this
            workspace&apos;s own history
          </p>
        </div>
        {snapshot.workspace === "exploration" ? <DataStateTag state="simulated" /> : null}
      </header>

      {b.series === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          Not enough fully observed history yet to compare methods. The benchmark needs at least{" "}
          {b.evaluationDays + b.windowDays} days of consumption records per series.
        </p>
      ) : (
        <>
          <section className="mb-6 rounded-panel border border-line bg-surface p-4 text-sm">
            <h2 className="mb-2 font-display text-base font-semibold text-forest-900">Result</h2>
            <p>
              Over {b.series} facility-medicine series,{" "}
              {best && lm && best.method === "lastmile"
                ? "the LASTMILE estimate had the lowest pooled error."
                : `${best?.label} had a lower pooled error than the LASTMILE estimate (MAE ${best?.mae?.toFixed(1)} vs ${lm?.mae?.toFixed(1)} per ${b.windowDays}-day window).`}{" "}
              Lowest error by series:{" "}
              {wins
                .map(([m, n]) => `${b.pooled.find((p) => p.method === m)?.label ?? m} ${n}`)
                .join(", ")}
              .
            </p>
            <p className="mt-2 text-slate-600">
              The LASTMILE estimate also reacts to demand surges (it switches to the recent 7-day
              mean when demand rises sharply). A stable series favours longer averages; a surge
              favours faster ones. These figures describe past fit on this data, not future
              accuracy, and they are not a clinical validation.
            </p>
          </section>

          <section
            aria-labelledby="pooled"
            className="mb-6 rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="pooled" className="mb-2 font-display text-base font-semibold text-forest-900">
              All series, pooled
            </h2>
            <BenchmarkTable
              rows={b.pooled}
              unit="units"
              caption="Forecast method errors over all series"
              extra={{
                header: "Median WAPE per series",
                value: (m) => {
                  const v = b.medianWape[m.method];
                  return v === null || v === undefined ? "n/a" : `${(v * 100).toFixed(1)}%`;
                },
              }}
            />
            <p className="mt-2 text-xs text-slate-600">
              Pooled errors weight high-volume medicines more; the median WAPE counts every series
              equally. Units differ between medicines, so pooled MAE is indicative only.
            </p>
          </section>

          {b.intermittent.series > 0 ? (
            <section
              aria-labelledby="intermittent"
              className="mb-6 rounded-panel border border-line bg-surface p-4"
            >
              <h2
                id="intermittent"
                className="mb-2 font-display text-base font-semibold text-forest-900"
              >
                Intermittent-demand series ({b.intermittent.series})
              </h2>
              <BenchmarkTable
                rows={b.intermittent.pooled}
                unit="units"
                caption="Errors on intermittent series"
              />
            </section>
          ) : (
            <p className="mb-6 text-sm text-slate-600">
              No series has intermittent demand (more than half of observed days at zero), so
              Croston&apos;s method was not evaluated.
            </p>
          )}

          <section
            aria-labelledby="calibration"
            className="mb-6 rounded-panel border border-line bg-surface p-4 text-sm"
          >
            <h2
              id="calibration"
              className="mb-2 font-display text-base font-semibold text-forest-900"
            >
              Pessimistic estimate calibration
            </h2>
            <p className="mb-2 text-slate-600">
              The pessimistic stockout assumes demand stays below a 90th-percentile bound, so actual
              demand should exceed it in about 10% of past windows. Compared with a seeded Monte
              Carlo bound that resamples the last 28 observed days.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-sm">
                <caption className="sr-only">How often actual demand exceeded each bound</caption>
                <thead className="text-xs uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="py-1 pr-3">
                      Window
                    </th>
                    <th scope="col" className="py-1 pr-3 text-right">
                      Windows
                    </th>
                    <th scope="col" className="py-1 pr-3 text-right">
                      Normal approximation (in use)
                    </th>
                    <th scope="col" className="py-1 text-right">
                      Monte Carlo bootstrap
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-line">
                  {b.calibration.map((c) => (
                    <tr key={c.horizonDays}>
                      <th scope="row" className="py-1.5 pr-3 font-normal">
                        {c.horizonDays} days
                      </th>
                      <td className="py-1.5 pr-3 text-right">{c.windows}</td>
                      <td className="py-1.5 pr-3 text-right">
                        {c.windows
                          ? `${((c.normalExceeded / c.windows) * 100).toFixed(1)}% exceeded`
                          : "n/a"}
                      </td>
                      <td className="py-1.5 text-right">
                        {c.windows
                          ? `${((c.bootstrapExceeded / c.windows) * 100).toFixed(1)}% exceeded`
                          : "n/a"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Below 10% means the bound is conservative (pessimistic stockouts are predicted early);
              above 10% means it is too optimistic. When the two methods are close, the simpler
              normal approximation is kept. This is a check on past data, not a calibrated
              probability.
            </p>
          </section>

          <section className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            <h2 className="mb-1 font-display text-base font-semibold text-forest-900">Method</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Rolling origin: each of the last {b.evaluationDays} days is a forecast origin. Every
                method sees only history before the origin and predicts the next {b.windowDays}{" "}
                days.
              </li>
              <li>
                Windows that contain a stockout-censored or missing day are skipped for every
                method, because dispensing then understates demand. An origin counts only when all
                methods can forecast it.
              </li>
              <li>
                MAE is the mean absolute error of the window total; WAPE is total absolute error
                over total actual; bias is the mean of forecast minus actual (positive means
                forecasts ran high).
              </li>
            </ul>
          </section>
        </>
      )}
    </>
  );
}
