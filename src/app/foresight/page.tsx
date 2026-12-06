import Link from "next/link";
import { RiskBadge } from "@/components/ui/risk-badges";
import { DEFAULT_POLICY } from "@/domain/policy";
import { fmtDec, fmtInt } from "@/lib/format";
import { getSnapshot } from "@/server/analytics/load";
import { byUrgency } from "@/server/analytics/summary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Foresight" };

type Search = { facility?: string; medicine?: string; risk?: string };

export default async function ForesightPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const snapshot = await getSnapshot();
  const rows = snapshot.pairs
    .filter((p) => !sp.facility || p.facility.code === sp.facility)
    .filter((p) => !sp.medicine || p.medicine.code === sp.medicine)
    .filter((p) => {
      if (!sp.risk) return true;
      if (sp.risk === "at-risk")
        return ["critical", "high", "moderate", "low"].includes(p.assessment.severity);
      return p.assessment.severity === sp.risk;
    })
    .sort(byUrgency);

  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Foresight</h1>
        <p className="text-sm text-slate-600">
          Predictive stockout intelligence for every facility and medicine
        </p>
      </header>

      <form
        method="get"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-line bg-surface p-3 text-sm"
      >
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Facility</span>
          <select
            name="facility"
            defaultValue={sp.facility ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">All facilities</option>
            {snapshot.facilities.map((f) => (
              <option key={f.id} value={f.code}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Medicine</span>
          <select
            name="medicine"
            defaultValue={sp.medicine ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">All medicines</option>
            {snapshot.medicines.map((m) => (
              <option key={m.id} value={m.code}>
                {m.name} {m.strength}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Risk</span>
          <select
            name="risk"
            defaultValue={sp.risk ?? ""}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">Any</option>
            <option value="at-risk">At risk (any level)</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="moderate">Moderate</option>
            <option value="low">Low</option>
            <option value="none">No stockout projected</option>
            <option value="unknown">Not assessed</option>
          </select>
        </label>
        <button
          type="submit"
          className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800"
        >
          Apply filters
        </button>
        <Link href="/foresight" className="py-2 text-forest-800 underline">
          Clear
        </Link>
      </form>

      <p className="mb-2 text-xs text-slate-600" aria-live="polite">
        {rows.length} of {snapshot.pairs.length} facility-medicine pairs ·{" "}
        {DEFAULT_POLICY.horizonDays}-day horizon · policy {snapshot.policyVersion}
      </p>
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
            {rows.slice(0, 300).map((p) => {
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
        <p className="mt-3 text-sm text-slate-600">No pairs match these filters.</p>
      ) : null}
    </>
  );
}
