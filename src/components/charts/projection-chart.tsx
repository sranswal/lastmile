import { fmtInt } from "@/lib/format";

interface Point {
  day: number;
  expected: number;
  pessimistic: number;
}

const W = 640;
const H = 220;
const M = { top: 12, right: 12, bottom: 28, left: 52 };

/**
 * Projected inventory. Everything drawn is forecast, so lines are dashed. The data table under
 * the chart carries the same numbers for keyboard and screen-reader users.
 */
export function ProjectionChart({
  points,
  safetyStock,
  unit,
}: {
  points: Point[];
  safetyStock: number | null;
  unit: string;
}) {
  if (points.length === 0) return null;
  const maxY = Math.max(1, ...points.map((p) => p.expected), safetyStock ?? 0);
  const x = (d: number) => M.left + (d / (points.length - 1 || 1)) * (W - M.left - M.right);
  const y = (v: number) => M.top + (1 - v / maxY) * (H - M.top - M.bottom);
  const line = (key: "expected" | "pessimistic") =>
    points
      .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.day).toFixed(1)},${y(p[key]).toFixed(1)}`)
      .join(" ");
  const ticksY = [0, 0.5, 1].map((f) => f * maxY);

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-labelledby="proj-title proj-desc"
        className="w-full"
      >
        <title id="proj-title">{`Projected usable inventory over the next ${points.length} days`}</title>
        <desc id="proj-desc">
          Forecast units of stock at the end of each day, expected and pessimistic, with the safety
          stock level.
        </desc>
        {ticksY.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="#dde1d6" />
            <text x={M.left - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#475569">
              {fmtInt(t)}
            </text>
          </g>
        ))}
        {[0, 7, 14, 21, points.length - 1]
          .filter(
            (d, i, all) => d <= points.length - 1 && (i === all.length - 1 || all.at(-1)! - d >= 4),
          )
          .map((d, i, all) => (
            <text
              key={d}
              x={x(d)}
              y={H - 8}
              // The first and last labels align to the plot edges so they are never clipped.
              textAnchor={i === 0 ? "start" : i === all.length - 1 ? "end" : "middle"}
              fontSize="11"
              fill="#475569"
            >
              {d === 0 ? "Today" : `+${d} d`}
            </text>
          ))}
        {safetyStock !== null ? (
          <g>
            <line
              x1={M.left}
              x2={W - M.right}
              y1={y(safetyStock)}
              y2={y(safetyStock)}
              stroke="#8a5300"
              strokeDasharray="2 3"
            />
            <text
              x={W - M.right}
              y={y(safetyStock) - 4}
              textAnchor="end"
              fontSize="11"
              fill="#8a5300"
            >
              Safety stock
            </text>
          </g>
        ) : null}
        <path
          d={line("pessimistic")}
          fill="none"
          stroke="#b42318"
          strokeWidth="2"
          strokeDasharray="2 3"
        />
        <path
          d={line("expected")}
          fill="none"
          stroke="#0f423f"
          strokeWidth="2.5"
          strokeDasharray="6 4"
        />
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-4 text-xs text-slate-600">
        <span>
          <span aria-hidden className="mr-1 inline-block h-0.5 w-5 bg-forest-800 align-middle" />
          Expected ({unit}s)
        </span>
        <span>
          <span aria-hidden className="mr-1 inline-block h-0.5 w-5 bg-critical align-middle" />
          Pessimistic (short dashes)
        </span>
        <span>Forecast, not observed data</span>
      </figcaption>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-forest-800 underline">View as table</summary>
        <div
          className="mt-2 max-h-56 overflow-auto"
          tabIndex={0}
          role="region"
          aria-label="Projected inventory data"
        >
          <table className="w-full text-left">
            <thead>
              <tr>
                <th scope="col" className="py-1 pr-3">
                  Day
                </th>
                <th scope="col" className="py-1 pr-3 text-right">
                  Expected
                </th>
                <th scope="col" className="py-1 text-right">
                  Pessimistic
                </th>
              </tr>
            </thead>
            <tbody className="tabular">
              {points.map((p) => (
                <tr key={p.day}>
                  <th scope="row" className="py-0.5 pr-3 font-normal">
                    {p.day === 0 ? "Today (end)" : `+${p.day}`}
                  </th>
                  <td className="py-0.5 pr-3 text-right">{fmtInt(p.expected)}</td>
                  <td className="py-0.5 text-right">{fmtInt(p.pessimistic)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
