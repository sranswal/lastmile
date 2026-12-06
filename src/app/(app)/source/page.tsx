import Link from "next/link";
import { RecommendationCard } from "@/components/source/recommendation-row";
import { OrderStatusBadge } from "@/components/source/urgency-badge";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { fmtInt } from "@/lib/format";
import { ListControls, Pager, paginate } from "@/components/ui/list-controls";
import { fmtDate } from "@/lib/format";
import { getProcurement, getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listOrders } from "@/server/procurement/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Source" };

export default async function SourcePage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; q?: string; tier?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const show = sp.show ?? "urgent";
  const actor = await requireActor();
  const [items, orders, settings] = await Promise.all([
    getProcurement(),
    listOrders(getPool(), actor.workspace),
    getSettings(),
  ]);
  const urgent = items.filter((i) => i.recommendation.urgency !== "planned");
  const planned = items.filter((i) => i.recommendation.urgency === "planned");
  const q = (sp.q ?? "").trim().toLowerCase();
  const visible = items.filter(
    (i) =>
      (show === "all" ||
        (show === "urgent"
          ? i.recommendation.urgency !== "planned"
          : i.recommendation.urgency === show)) &&
      (!sp.tier || String(i.pair.medicine.tier) === sp.tier) &&
      (!q ||
        `${i.pair.medicine.name} ${i.pair.medicine.strength} ${i.pair.facility.name} ${i.pair.facility.code}`
          .toLowerCase()
          .includes(q)),
  );
  const { items: pageItems, page, pages } = paginate(visible, sp.page, 10);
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
          Order-up-to policy: lead time plus a 30-day cycle plus safety stock. Prices and lead times
          come from supplier records.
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
                    <td className="tabular px-3 py-2">{fmtDate(o.expectedOn)}</td>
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
            {urgent.length} urgent, {planned.length} planned.
          </p>
        </div>
        <ListControls
          action="/source"
          q={sp.q}
          placeholder="Medicine or facility"
          selects={[
            {
              name: "show",
              label: "Urgency",
              value: show === "urgent" ? "" : show,
              options: [
                { value: "", label: "Urgent (emergency, now, soon)" },
                { value: "emergency", label: "Emergency supply needed" },
                { value: "order_now", label: "Order now" },
                { value: "order_soon", label: "Order soon" },
                { value: "planned", label: "Planned" },
                { value: "all", label: "All recommendations" },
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
          shown={visible.length}
          total={items.length}
        />
        {visible.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            {items.length === 0
              ? "No procurement is needed at current stock and demand."
              : show === "urgent" && !q && !sp.tier
                ? "No urgent procurement. Choose Planned or All recommendations to see the rest."
                : "No recommendations match these filters."}
          </p>
        ) : (
          <div className="space-y-3">
            {pageItems.map((i) => (
              <RecommendationCard
                key={`${i.pair.facility.id}-${i.pair.medicine.id}`}
                item={i}
                currency={settings.currency}
                canRequest={
                  can(actor, "procurement.manage", { facilityId: i.pair.facility.id }) &&
                  !requested.has(`${i.pair.facility.id}|${i.pair.medicine.id}`)
                }
              />
            ))}
            <Pager
              action="/source"
              params={{ show: sp.show, q: sp.q, tier: sp.tier }}
              page={page}
              pages={pages}
            />
          </div>
        )}
      </section>
    </>
  );
}
