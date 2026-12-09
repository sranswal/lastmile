import type { HistoryPoint } from "@/server/analytics/detail";
import { fmtInt } from "@/lib/format";

const W = 640;
const H = 180;
const M = { top: 10, right: 12, bottom: 26, left: 52 };

/**
 * Observed daily dispensing. Solid bars are observed days; hollow bars are days when the facility
 * ran out, so the bar is only a lower bound on demand. Days with no record are left blank.
 */
export function HistoryChart({
  history,
  days,
  dailyDemand,
  unit,
}: {
  history: HistoryPoint[];
  days: string[];
  dailyDemand: number | null;
  unit: string;
}) {
  const byDay = new Map(history.map((h) => [h.day, h]));
  const maxY = Math.max(1, ...history.map((h) => h.quantity), dailyDemand ?? 0);
  const bw = (W - M.left - M.right) / days.length;
  const y = (v: number) => M.top + (1 - v / maxY) * (H - M.top - M.bottom);
  const censored = history.filter((h) => h.status === "censored").length;
  const missing = days.filter((d) => !byDay.has(d)).length;

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-labelledby="hist-title hist-desc"
        className="w-full"
      >
        <title id="hist-title">{`Observed daily consumption, last ${days.length} days`}</title>
        <desc id="hist-desc">
          {`Units dispensed per day. ${censored} day(s) were stockout-censored and ${missing} day(s) have no record.`}
        </desc>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={M.left} x2={W - M.right} y1={y(f * maxY)} y2={y(f * maxY)} stroke="#dde1d6" />
            <text x={M.left - 6} y={y(f * maxY) + 4} textAnchor="end" fontSize="11" fill="#475569">
              {fmtInt(f * maxY)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const h = byDay.get(d);
          if (!h) return null;
          const top = y(h.quantity);
          const base = y(0);
          const isCensored = h.status === "censored";
          return (
            <rect
              key={d}
              x={M.left + i * bw + 0.5}
              y={top}
              width={Math.max(1, bw - 1)}
              height={Math.max(0.5, base - top)}
              fill={isCensored ? "#ffffff" : "#175a56"}
              stroke={isCensored ? "#b42318" : "none"}
              strokeWidth={isCensored ? 1.2 : 0}
            />
          );
        })}
        {dailyDemand !== null ? (
          <line
            x1={M.left}
            x2={W - M.right}
            y1={y(dailyDemand)}
            y2={y(dailyDemand)}
            stroke="#1d4f91"
            strokeDasharray="6 4"
            strokeWidth="2"
          />
        ) : null}
        <text x={M.left} y={H - 8} fontSize="11" fill="#475569">
          {days[0]}
        </text>
        <text x={W - M.right} y={H - 8} textAnchor="end" fontSize="11" fill="#475569">
          {days[days.length - 1]}
        </text>
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-4 text-xs text-slate-600">
        <span>
          <span aria-hidden className="mr-1 inline-block h-3 w-3 bg-forest-700 align-middle" />
          Observed ({unit}s per day)
        </span>
        <span>
          <span
            aria-hidden
            className="mr-1 inline-block h-3 w-3 border border-critical bg-white align-middle"
          />
          Stockout day (lower bound)
        </span>
        {dailyDemand !== null ? (
          <span>
            <span aria-hidden className="mr-1 inline-block h-0.5 w-5 bg-info align-middle" />
            Forecast daily demand
          </span>
        ) : null}
        {missing > 0 ? <span>{missing} day(s) without a record</span> : null}
      </figcaption>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-forest-800 underline">
          View consumption as table
        </summary>
        <div
          className="mt-2 max-h-56 overflow-auto"
          tabIndex={0}
          role="region"
          aria-label="Daily consumption data"
        >
          <table className="w-full text-left">
            <caption className="sr-only">Daily consumption in {unit}s</caption>
            <thead>
              <tr>
                <th scope="col" className="p-1">
                  Date
                </th>
                <th scope="col" className="p-1 text-right">
                  Dispensed ({unit}s)
                </th>
                <th scope="col" className="p-1">
                  Observation
                </th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const point = byDay.get(day);
                return (
                  <tr key={day}>
                    <th scope="row" className="p-1 font-normal">
                      {day}
                    </th>
                    <td className="p-1 text-right tabular">
                      {point ? fmtInt(point.quantity) : "—"}
                    </td>
                    <td className="p-1">
                      {!point
                        ? "No record"
                        : point.status === "censored"
                          ? "Stockout day (lower bound)"
                          : "Observed"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
