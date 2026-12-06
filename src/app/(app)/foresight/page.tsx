import Link from "next/link";
import { ListControls, Pager, paginate } from "@/components/ui/list-controls";
import { RiskBadge } from "@/components/ui/risk-badges";
import { DEFAULT_POLICY } from "@/domain/policy";
import { fmtDec, fmtInt } from "@/lib/format";
import { getSnapshot } from "@/server/analytics/load";
import { byUrgency } from "@/server/analytics/summary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Foresight" };

type Search = {
  facility?: string;
  medicine?: string;
  risk?: string;
  tier?: string;
  q?: string;
  page?: string;
};

const RISKS = ["critical", "high", "moderate", "low", "none", "unknown"] as const;
const RISK_LABEL: Record<(typeof RISKS)[number], string> = {
  critical: "Critical",
  high: "High",
  moderate: "Moderate",
  low: "Low",
  none: "No stockout projected",
  unknown: "Not assessed (too little history)",
};

export default async function ForesightPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const snapshot = await getSnapshot();
  const rows = snapshot.pairs
    .filter((p) => !sp.facility || p.facility.code === sp.facility)
    .filter((p) => !sp.medicine || p.medicine.code === sp.medicine)
    .filter((p) => !sp.tier || String(p.medicine.tier) === sp.tier)
    .filter((p) => {
      const q = (sp.q ?? "").trim().toLowerCase();
      return (
        !q ||
        `${p.medicine.name} ${p.medicine.strength} ${p.medicine.code} ${p.facility.name} ${p.facility.code}`
          .toLowerCase()
          .includes(q)
      );
    })
    .filter((p) => {
      if (!sp.risk) return true;
      if (sp.risk === "at-risk")
        return ["critical", "high", "moderate", "low"].includes(p.assessment.severity);
      return p.assessment.severity === sp.risk;
    })
    .sort(byUrgency);
  const { items, page, pages } = paginate(rows, sp.page, 40);
  const counts = Object.fromEntries(
    RISKS.map((r) => [r, snapshot.pairs.filter((p) => p.assessment.severity === r).length]),
  ) as Record<(typeof RISKS)[number], number>;
  const params = {
    facility: sp.facility,
    medicine: sp.medicine,
    risk: sp.risk,
    tier: sp.tier,
    q: sp.q,
  };

  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Foresight</h1>
        <p className="text-sm text-slate-600">
          Predictive stockout intelligence for every facility and medicine
        </p>
      </header>
      <nav aria-label="Risk summary" className="mb-3 flex flex-wrap gap-2 text-sm">
        {RISKS.map((r) => (
          <Link
            key={r}
            href={`/foresight?risk=${r}`}
            aria-current={sp.risk === r ? "true" : undefined}
            className="flex items-center gap-1.5 rounded-control border border-line bg-surface px-2 py-1 hover:border-forest-700"
          >
            <RiskBadge severity={r} />
            <span className="tabular font-semibold">{counts[r]}</span>
          </Link>
        ))}
      </nav>
      <ListControls
        action="/foresight"
        q={sp.q}
        placeholder="Medicine, facility or code"
        selects={[
          {
            name: "facility",
            label: "Facility",
            value: sp.facility,
            options: [
              { value: "", label: "All facilities" },
              ...snapshot.facilities.map((f) => ({ value: f.code, label: f.name })),
            ],
          },
          {
            name: "medicine",
            label: "Medicine",
            value: sp.medicine,
            options: [
              { value: "", label: "All medicines" },
              ...snapshot.medicines.map((m) => ({
                value: m.code,
                label: `${m.name} ${m.strength}`,
              })),
            ],
          },
          {
            name: "risk",
            label: "Risk",
            value: sp.risk,
            options: [
              { value: "", label: "Any" },
              { value: "at-risk", label: "At risk (any level)" },
              ...RISKS.map((r) => ({ value: r, label: RISK_LABEL[r] })),
            ],
          },
          {
            name: "tier",
            label: "Criticality",
            value: sp.tier,
            options: [
              { value: "", label: "All tiers" },
              { value: "1", label: "Tier 1" },
              { value: "2", label: "Tier 2" },
              { value: "3", label: "Tier 3" },
            ],
          },
        ]}
        shown={rows.length}
        total={snapshot.pairs.length}
      />
      <p className="mb-2 text-xs text-slate-600">
        Ordered by risk, criticality, then time to stockout · {DEFAULT_POLICY.horizonDays}-day
        horizon · policy {snapshot.policyVersion}. &quot;Not assessed&quot; means there is not
        enough history to forecast; it is not the same as low risk.{" "}
        <Link className="underline" href="/foresight/benchmark">
          How accurate are these forecasts?
        </Link>
      </p>{" "}
      <div className="overflow-x-auto rounded-panel border border-line bg-surface">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <caption className="sr-only">Stockout assessment by facility and medicine</caption>
          <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2">
                Medicine
              </th>
              <th scope="col" className="px-3 py-2">
                Facility
              </th>
              <th scope="col" className="px-3 py-2">
                Risk
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Usable stock
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Daily demand
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Stockout (pessimistic)
              </th>
              <th scope="col" className="px-3 py-2">
                Evidence
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.map((p) => {
              const a = p.assessment;
              return (
                <tr key={`${p.facility.id}-${p.medicine.id}`}>
                  <td className="px-3 py-2">
                    <Link
                      className="font-semibold text-forest-900 underline underline-offset-2"
                      href={`/foresight/${p.facility.code}/${p.medicine.code}`}
                    >
                      {p.medicine.name}
                    </Link>
                    <div className="text-xs text-slate-600">
                      {p.medicine.strength} · Tier {p.medicine.tier}
                    </div>
                  </td>
                  <td className="px-3 py-2">{p.facility.name}</td>
                  <td className="px-3 py-2">
                    <RiskBadge severity={a.severity} />
                  </td>
                  <td className="tabular px-3 py-2 text-right">{fmtInt(a.stock.usable)}</td>
                  <td className="tabular px-3 py-2 text-right">
                    {a.demand.dailyDemand === null ? "n/a" : fmtDec(a.demand.dailyDemand)}
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {a.demand.dailyDemand === null
                      ? "n/a"
                      : a.pessimisticStockoutInDays === null
                        ? "None"
                        : `${fmtDec(a.pessimisticStockoutInDays)} d`}
                  </td>
                  <td className="px-3 py-2 capitalize">{a.demand.evidence}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">
          {snapshot.pairs.length === 0
            ? "Nothing to forecast yet. Forecasts appear once facilities have stock and consumption history."
            : "No pairs match these filters."}
        </p>
      ) : (
        <div className="mt-3">
          <Pager action="/foresight" params={params} page={page} pages={pages} />
        </div>
      )}
    </>
  );
}
