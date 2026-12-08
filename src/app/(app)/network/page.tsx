import { FacilityTypeLabel } from "@/components/icons/facility-type";
import { facilityIcon } from "@/components/icons/registry";
import Link from "next/link";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { RiskBadge } from "@/components/ui/risk-badges";
import type { Severity } from "@/domain/assess";
import { FACILITY_TYPE_LABEL, fmtInt } from "@/lib/format";
import { getPlan, getSnapshot } from "@/server/analytics/load";
import type { SandboxResult } from "@/server/analytics/sandbox";
import { severityRank } from "@/server/analytics/summary";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Network" };

type Search = { medicine?: string; type?: string; show?: string; run?: string };

const FILL: Record<Severity, string> = {
  critical: "#b42318",
  high: "#d9480f",
  moderate: "#8a5300",
  low: "#1d4f91",
  none: "#0b6b4a",
  unknown: "#5b6470",
};
// Shapes carry the risk level as well as colour, so the map reads without colour vision.
const SHAPE: Record<Severity, "diamond" | "triangle" | "square" | "circle"> = {
  critical: "diamond",
  high: "diamond",
  moderate: "triangle",
  low: "square",
  none: "circle",
  unknown: "circle",
};

const W = 900;
const H = 560;
const px = (x: number) => 40 + (x / 100) * (W - 80);
const py = (y: number) => 30 + (y / 100) * (H - 60);

function Marker({
  shape,
  x,
  y,
  fill,
}: {
  shape: (typeof SHAPE)[Severity];
  x: number;
  y: number;
  fill: string;
}) {
  const r = 11;
  if (shape === "diamond")
    return (
      <polygon
        points={`${x},${y - r - 2} ${x + r + 2},${y} ${x},${y + r + 2} ${x - r - 2},${y}`}
        fill={fill}
        stroke="#fff"
        strokeWidth="2"
      />
    );
  if (shape === "triangle")
    return (
      <polygon
        points={`${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}`}
        fill={fill}
        stroke="#fff"
        strokeWidth="2"
      />
    );
  if (shape === "square")
    return (
      <rect
        x={x - r}
        y={y - r}
        width={r * 2}
        height={r * 2}
        fill={fill}
        stroke="#fff"
        strokeWidth="2"
      />
    );
  return <circle cx={x} cy={y} r={r} fill={fill} stroke="#fff" strokeWidth="2" />;
}

export default async function NetworkPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [snapshot, plan, transfers] = await Promise.all([
    getSnapshot(),
    getPlan(),
    listTransfers(getPool(), actor.workspace),
  ]);
  const medicine = snapshot.medicines.find((m) => m.code === sp.medicine) ?? null;
  const show = sp.show ?? "all";

  let run: SandboxResult | null = null;
  if (sp.run && /^[0-9a-f-]{36}$/i.test(sp.run)) {
    const r = await getPool().query<{ result: SandboxResult }>(
      "SELECT result FROM simulation_run WHERE id = $1 AND workspace = $2",
      [sp.run, actor.workspace],
    );
    run = r.rows[0]?.result ?? null;
  }
  const runs = await getPool().query<{ id: string; seq: number; name: string }>(
    "SELECT id, seq, name FROM simulation_run WHERE workspace = $1 ORDER BY created_at DESC LIMIT 10",
    [actor.workspace],
  );

  // Facilities without a recorded map position are placed on a ring, in code order, and marked.
  const unplaced = snapshot.facilities.filter((f) => f.x === null || f.y === null);
  const point = new Map<string, { x: number; y: number; auto: boolean }>();
  for (const f of snapshot.facilities)
    if (f.x !== null && f.y !== null) point.set(f.id, { x: px(f.x), y: py(f.y), auto: false });
  unplaced.forEach((f, i) => {
    const t = (2 * Math.PI * i) / Math.max(1, unplaced.length) - Math.PI / 2;
    point.set(f.id, {
      x: W / 2 + Math.cos(t) * (W / 2 - 90),
      y: H / 2 + Math.sin(t) * (H / 2 - 60),
      auto: true,
    });
  });
  const nodes = snapshot.facilities
    .filter((f) => !sp.type || f.type === sp.type)
    .map((f) => {
      const pairs = snapshot.pairs.filter(
        (p) => p.facility.id === f.id && (!medicine || p.medicine.id === medicine.id),
      );
      const worst = pairs.reduce<Severity>(
        (w, p) =>
          severityRank(p.assessment.severity) > severityRank(w) ? p.assessment.severity : w,
        pairs.length ? "none" : "unknown",
      );
      const pair = medicine ? pairs[0] : undefined;
      const simUnmet = run
        ? run.worstPairs
            .filter((w) => w.facility === f.code && (!medicine || w.medicine === medicine.code))
            .reduce((s, w) => s + w.combinedUnmet, 0)
        : 0;
      return {
        f,
        worst,
        pair,
        atRisk: pairs.filter((p) => severityRank(p.assessment.severity) > 0).length,
        simUnmet,
      };
    });
  const visible = new Set(nodes.map((n) => n.f.id));

  const routes = snapshot.routes.filter(
    (r) =>
      r.fromFacilityId < r.toFacilityId &&
      visible.has(r.fromFacilityId) &&
      visible.has(r.toFacilityId),
  );
  const proposals =
    show === "active"
      ? []
      : plan.recipients
          .flatMap((r) => r.proposals)
          .filter((p) => !medicine || p.medicine.id === medicine.id);
  const active =
    show === "proposed"
      ? []
      : transfers.filter(
          (t) =>
            ["reserved", "dispatched", "in_transit"].includes(t.status) &&
            (!medicine || t.medicine.id === medicine.id),
        );
  const pos = (id: string) => point.get(id) ?? null;
  // Put each label on the side of its marker that is furthest from the routes meeting there.
  const LABEL_SPOTS = [
    { dx: 0, dy: 28, anchor: "middle" as const, angle: Math.PI / 2 },
    { dx: 0, dy: -20, anchor: "middle" as const, angle: -Math.PI / 2 },
    { dx: 20, dy: 4, anchor: "start" as const, angle: 0 },
    { dx: -20, dy: 4, anchor: "end" as const, angle: Math.PI },
  ];
  const labelSpot = (id: string) => {
    const here = pos(id)!;
    const angles = snapshot.routes
      .filter((r) => r.fromFacilityId === id || r.toFacilityId === id)
      .map((r) => pos(r.fromFacilityId === id ? r.toFacilityId : r.fromFacilityId))
      .filter((o): o is NonNullable<typeof o> => o !== null)
      .map((o) => Math.atan2(o.y - here.y, o.x - here.x));
    const gap = (a: number, b: number) => {
      const d = Math.abs(a - b) % (2 * Math.PI);
      return d > Math.PI ? 2 * Math.PI - d : d;
    };
    return LABEL_SPOTS.reduce(
      (best, s) => {
        const clearance = angles.length ? Math.min(...angles.map((a) => gap(a, s.angle))) : Math.PI;
        return clearance > best.clearance + 0.35 ? { spot: s, clearance } : best;
      },
      {
        spot: LABEL_SPOTS[0]!,
        clearance: angles.length
          ? Math.min(...angles.map((a) => gap(a, LABEL_SPOTS[0]!.angle)))
          : Math.PI,
      },
    ).spot;
  };

  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Network</h1>
          <p className="text-sm text-slate-600">
            Supply network schematic: facility risk, routes, recommendations, and transfers in
            progress
          </p>
        </div>
        {snapshot.workspace !== "operational" ? <DataStateTag state="simulated" /> : null}
      </header>

      <form
        method="get"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-line bg-surface p-3 text-sm"
      >
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Medicine</span>
          <select
            name="medicine"
            defaultValue={sp.medicine ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">All medicines (worst risk)</option>
            {snapshot.medicines.map((m) => (
              <option key={m.id} value={m.code}>
                {m.name} {m.strength}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Facility type</span>
          <select
            name="type"
            defaultValue={sp.type ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">All types</option>
            {[...new Set(snapshot.facilities.map((f) => f.type))].map((t) => (
              <option key={t} value={t}>
                {FACILITY_TYPE_LABEL[t] ?? t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Transfers</span>
          <select
            name="show"
            defaultValue={show}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="all">Proposed and in progress</option>
            <option value="proposed">Proposed only</option>
            <option value="active">In progress only</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Sandbox overlay</span>
          <select
            name="run"
            defaultValue={sp.run ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">None</option>
            {runs.rows.map((r) => (
              <option key={r.id} value={r.id}>
                Run {r.seq}: {r.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800"
        >
          Apply
        </button>
        <Link href="/network" className="py-2 text-forest-800 underline">
          Clear
        </Link>
      </form>

      <figure className="mb-4 rounded-panel border border-line bg-surface p-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="group"
          aria-labelledby="map-title map-desc"
        >
          <title id="map-title">Schematic of the supply network</title>
          <desc id="map-desc">
            Facilities placed on a schematic grid, not geographic positions. Lines are transport
            links; dashed red links are closed. Arrows show proposed and in-progress transfers. The
            facility list below the map carries the same information.
          </desc>
          <defs>
            <marker
              id="arrow-proposed"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" fill="#1d4f91" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" fill="#0f423f" />
            </marker>
          </defs>
          {routes.map((r) => {
            const a = pos(r.fromFacilityId)!;
            const b = pos(r.toFacilityId)!;
            return (
              <line
                key={`${r.fromFacilityId}-${r.toFacilityId}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={r.available ? "#dde1d6" : "#b42318"}
                strokeWidth={r.available ? 1.5 : 2}
                strokeDasharray={r.available ? undefined : "6 4"}
              />
            );
          })}
          {proposals.map((p) => {
            const a = pos(p.donor.id);
            const b = pos(p.recipient.id);
            if (!a || !b) return null;
            return (
              <line
                key={p.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#1d4f91"
                strokeWidth="2"
                strokeDasharray="4 3"
                markerEnd="url(#arrow-proposed)"
              >
                <title>{`Proposed: ${p.quantity} ${p.medicine.unit}s of ${p.medicine.name}, ${p.donor.name} to ${p.recipient.name}`}</title>
              </line>
            );
          })}
          {active.map((t) => {
            const a = pos(t.donor.id);
            const b = pos(t.recipient.id);
            if (!a || !b) return null;
            return (
              <line
                key={t.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#0f423f"
                strokeWidth="3.5"
                markerEnd="url(#arrow-active)"
              >
                <title>{`Transfer ${t.seq} (${t.status}): ${t.quantity} ${t.medicine.unit}s of ${t.medicine.name}. Arrival is an estimate from the route record, not live tracking.`}</title>
              </line>
            );
          })}
          {nodes.map((n) => {
            const { x, y, auto } = pos(n.f.id)!;
            const spot = labelSpot(n.f.id);
            return (
              <a
                key={n.f.id}
                href={
                  medicine ? `/foresight/${n.f.code}/${medicine.code}` : `/facilities/${n.f.code}`
                }
                aria-label={`${n.f.name} (${facilityIcon(n.f.type).label}), ${n.worst === "none" ? "no stockout projected" : n.worst === "unknown" ? "not assessed" : `${n.worst} risk`}`}
              >
                <title>{`${n.f.name}: ${n.worst}${n.pair ? `, ${n.pair.assessment.stock.usable} usable ${n.pair.medicine.unit}s` : `, ${n.atRisk} medicines at risk`}`}</title>
                {n.simUnmet > 0 ? (
                  <circle
                    cx={x}
                    cy={y}
                    r={22}
                    fill="none"
                    stroke="#8a5300"
                    strokeWidth="3"
                    strokeDasharray="3 2"
                  />
                ) : null}
                <Marker shape={SHAPE[n.worst]} x={x} y={y} fill={FILL[n.worst]} />
                {(() => {
                  const TypeIcon = facilityIcon(n.f.type).icon;
                  // The facility type, drawn above the risk marker (the type is also in the label).
                  return (
                    <TypeIcon
                      aria-hidden
                      x={x - 7}
                      y={y - 31}
                      width={14}
                      height={14}
                      color="#092D2B"
                      strokeWidth={2.25}
                    />
                  );
                })()}
                <text
                  x={x + spot.dx}
                  y={y + spot.dy}
                  textAnchor={spot.anchor}
                  fontSize="12"
                  fill="#0f1f1e"
                  fontWeight="600"
                  // A white halo keeps the label readable where it crosses a route line.
                  stroke="#ffffff"
                  strokeWidth="4"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {n.f.code.replace(/^[A-Z]+-/, "")}
                  {auto ? " *" : ""}
                </text>
              </a>
            );
          })}
        </svg>
        <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 px-2 text-xs text-slate-600">
          <span>
            Diamond: critical or high risk · Triangle: moderate · Square: low · Circle: no stockout
            projected or not assessed
          </span>
          <span>
            Dashed blue arrow: proposed transfer · Solid arrow: approved transfer in progress ·
            Dashed red line: closed route
          </span>
          {run ? (
            <span>
              Dotted ring: unmet demand remains in Sandbox run &quot;{run.scenario.name}&quot; with
              the combined strategy
            </span>
          ) : null}
          <span>
            Positions are schematic. Travel times come from route records, not live tracking.
          </span>
          {unplaced.length ? (
            <span>
              * No map position recorded; placed automatically. Set one in Admin, Facilities.
            </span>
          ) : null}
        </figcaption>
      </figure>

      <section aria-labelledby="list">
        <h2 id="list" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Facilities{medicine ? `: ${medicine.name}` : ""}
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Facilities shown on the map</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Facility
                </th>
                <th scope="col" className="px-3 py-2">
                  Type
                </th>
                <th scope="col" className="px-3 py-2">
                  {medicine ? "Risk" : "Highest risk"}
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  {medicine ? "Usable stock" : "Medicines at risk"}
                </th>
                {run ? (
                  <th scope="col" className="px-3 py-2 text-right">
                    Sandbox unmet (combined)
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {nodes.map((n) => (
                <tr key={n.f.id}>
                  <td className="px-3 py-2">
                    <Link
                      className="font-semibold text-forest-900 underline"
                      href={`/facilities/${n.f.code}`}
                    >
                      {n.f.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <FacilityTypeLabel type={n.f.type} />
                  </td>
                  <td className="px-3 py-2">
                    <RiskBadge severity={n.worst} />
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {medicine
                      ? n.pair
                        ? fmtInt(n.pair.assessment.stock.usable)
                        : "Not stocked"
                      : n.atRisk}
                  </td>
                  {run ? (
                    <td className="tabular px-3 py-2 text-right">{fmtInt(n.simUnmet)}</td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
