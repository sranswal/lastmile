import Link from "next/link";
import { RecommendationCard } from "@/components/source/recommendation-row";
import { OrderStatusBadge } from "@/components/source/urgency-badge";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { fmtInt } from "@/lib/format";
import { getProcurement } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listOrders } from "@/server/procurement/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Source" };

export default async function SourcePage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>;
}) {
  const { show } = await searchParams;
  const actor = await requireActor();
  const [items, orders] = await Promise.all([
    getProcurement(),
    listOrders(getPool(), actor.workspace),
  ]);
  const urgent = items.filter((i) => i.recommendation.urgency !== "planned");
  const planned = items.filter((i) => i.recommendation.urgency === "planned");
  const visible = show === "all" ? items : urgent;
  const requested = new Set(
    orders.filter((o) => o.status === "requested").map((o) => `${o.facility.id}|${o.medicine.id}`),
  );

  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Source</h1>
          <p className="text-sm text-slate-600">
            Procurement planning for needs that redistribution does not cover
          </p>
        </div>
        <p className="flex items-center gap-2 text-xs text-slate-600">
          <DataStateTag state="forecast" />
          Order-up-to policy: lead time plus a 30-day cycle plus safety stock. Simulated prices and
          lead times.
        </p>
      </header>

      <section aria-labelledby="orders" className="mb-8">
        <h2 id="orders" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Open purchase orders
        </h2>
        {orders.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No open purchase orders.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <caption className="sr-only">Open purchase orders</caption>
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Order
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Medicine
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Facility
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Outstanding
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Expected
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2">
                      <Link
                        className="font-mono text-xs font-semibold text-forest-900 underline"
                        href={`/source/orders/${o.id}`}
                      >
                        {o.poNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{o.medicine.name}</td>
                    <td className="px-3 py-2">{o.facility.name}</td>
                    <td className="tabular px-3 py-2 text-right">
                      {fmtInt(o.quantity - o.received)} {o.medicine.unit}s
                    </td>
                    <td className="tabular px-3 py-2">{o.expectedOn}</td>
                    <td className="px-3 py-2">
                      <OrderStatusBadge status={o.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="recs">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="recs" className="font-display text-lg font-semibold text-forest-900">
            Recommendations
          </h2>
          <p className="text-sm">
            {urgent.length} urgent, {planned.length} planned.{" "}
            {show === "all" ? (
              <Link className="underline" href="/source">
                Show urgent only
              </Link>
            ) : (
              <Link className="underline" href="/source?show=all">
                Show all
              </Link>
            )}
          </p>
        </div>
        {visible.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            {items.length === 0
              ? "No procurement is needed at current stock and demand."
              : "No urgent procurement. Planned replenishment is listed under Show all."}
          </p>
        ) : (
          <div className="space-y-3">
            {visible.slice(0, 60).map((i) => (
              <RecommendationCard
                key={`${i.pair.facility.id}-${i.pair.medicine.id}`}
                item={i}
                canRequest={
                  can(actor, "procurement.manage", { facilityId: i.pair.facility.id }) &&
                  !requested.has(`${i.pair.facility.id}|${i.pair.medicine.id}`)
                }
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
