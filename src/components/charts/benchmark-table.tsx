import type { MethodSummary } from "@/domain/benchmark";
import { fmtDec } from "@/lib/format";

/** Forecast method errors from the rolling-origin benchmark, lowest error first. */
export function BenchmarkTable({
  rows,
  unit,
  caption,
  extra,
}: {
  rows: MethodSummary[];
  unit: string;
  caption: string;
  extra?: { header: string; value: (m: MethodSummary) => string };
}) {
  const sorted = [...rows].sort((a, b) => (a.mae ?? Infinity) - (b.mae ?? Infinity));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-xs uppercase tracking-wide text-slate-600">
          <tr>
            <th scope="col" className="py-1 pr-3">
              Method
            </th>
            <th scope="col" className="py-1 pr-3 text-right">
              MAE ({unit} per window)
            </th>
            <th scope="col" className="py-1 pr-3 text-right">
              WAPE
            </th>
            <th scope="col" className="py-1 pr-3 text-right">
              Bias
            </th>
            {extra ? (
              <th scope="col" className="py-1 text-right">
                {extra.header}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="tabular divide-y divide-line">
          {sorted.map((m) => (
            <tr key={m.method} className={m.method === "lastmile" ? "font-semibold" : undefined}>
              <th scope="row" className="py-1.5 pr-3 font-normal">
                {m.label}
                {m.method === "lastmile" ? " (in use)" : ""}
              </th>
              <td className="py-1.5 pr-3 text-right">{m.mae === null ? "n/a" : fmtDec(m.mae)}</td>
              <td className="py-1.5 pr-3 text-right">
                {m.wape === null ? "not defined" : `${(m.wape * 100).toFixed(1)}%`}
              </td>
              <td className="py-1.5 pr-3 text-right">
                {m.bias === null ? "n/a" : `${m.bias >= 0 ? "+" : ""}${fmtDec(m.bias)}`}
              </td>
              {extra ? <td className="py-1.5 text-right">{extra.value(m)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
