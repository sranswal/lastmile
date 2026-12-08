import { SetupIllustration } from "@/components/brand/illustrations";
import Link from "next/link";
import { StatusBadge, type Severity } from "@/components/ui/status-badge";
import type { Capability, Readiness, SetupStep } from "@/server/analytics/readiness";

const STEP: Record<SetupStep["status"], { severity: Severity; label: string }> = {
  done: { severity: "healthy", label: "Done" },
  partial: { severity: "warning", label: "In progress" },
  todo: { severity: "inactive", label: "To do" },
};
const CAP: Record<Capability["status"], { severity: Severity; label: string }> = {
  ready: { severity: "healthy", label: "Ready" },
  limited: { severity: "warning", label: "Limited" },
  blocked: { severity: "critical", label: "Needs data" },
};

/** The guided setup checklist. Progress is counted from persisted records, never assumed. */
export function SetupChecklist({ readiness }: { readiness: Readiness }) {
  const tasks = readiness.steps.filter((s) => s.id !== "review");
  const done = tasks.filter((s) => s.status === "done").length;
  return (
    <section
      aria-labelledby="setup"
      className="mb-6 rounded-panel border border-line bg-surface p-4"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="setup" className="font-display text-lg font-semibold text-forest-900">
          Network setup
        </h2>
        <p className="text-sm text-slate-600">
          {done} of {tasks.length} tasks complete
        </p>
      </div>
      {done === 0 ? (
        <div className="mb-3 flex items-center gap-4 rounded-control bg-ivory p-3 text-sm text-slate-600">
          <SetupIllustration className="w-28 shrink-0" />
          <p>
            This workspace is empty. Work through the steps below in order: facilities and medicines
            first, then suppliers, routes, opening stock, and consumption history. Each step can be
            done with forms or a CSV file.
          </p>
        </div>
      ) : null}
      <ol className="divide-y divide-line">
        {readiness.steps.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-start gap-3 py-2.5">
            <span
              aria-hidden
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-forest-100 text-xs font-bold text-forest-900"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-forest-900">{s.title}</p>
              <p className="text-sm text-slate-600">{s.detail}</p>
            </div>
            <StatusBadge severity={STEP[s.status].severity}>{STEP[s.status].label}</StatusBadge>
            <Link
              href={s.href}
              className="rounded-control border border-forest-900 px-3 py-1 text-sm font-semibold text-forest-900 hover:bg-forest-100"
            >
              {s.status === "done" ? "Review" : "Open"}
              <span className="sr-only">: {s.title}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function CapabilityList({ readiness }: { readiness: Readiness }) {
  return (
    <section
      aria-labelledby="capabilities"
      className="mb-6 rounded-panel border border-line bg-surface p-4"
    >
      <h2 id="capabilities" className="mb-2 font-display text-lg font-semibold text-forest-900">
        What LASTMILE can do with this data
      </h2>
      <ul className="grid gap-2 md:grid-cols-2">
        {readiness.capabilities.map((c) => (
          <li key={c.id} className="rounded-control border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={c.href} className="font-semibold text-forest-900 underline">
                {c.label}
              </Link>
              <StatusBadge severity={CAP[c.status].severity}>{CAP[c.status].label}</StatusBadge>
            </div>
            <p className="mt-1 text-sm text-slate-600">{c.reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GapList({ readiness }: { readiness: Readiness }) {
  const g = readiness.gaps;
  const items: { key: string; text: React.ReactNode; href: string }[] = [];
  const names = (xs: string[]) =>
    xs.length > 6 ? `${xs.slice(0, 6).join(", ")} and ${xs.length - 6} more` : xs.join(", ");
  if (g.facilitiesWithoutInventory.length)
    items.push({
      key: "inv",
      text: `No stock on record: ${names(g.facilitiesWithoutInventory)}.`,
      href: "/admin/inventory",
    });
  if (g.facilitiesWithoutRoutes.length)
    items.push({
      key: "routes",
      text: `No available route: ${names(g.facilitiesWithoutRoutes)}.`,
      href: "/admin/routes",
    });
  if (g.unavailableRoutes)
    items.push({
      key: "closed",
      text: `${g.unavailableRoutes} routes are marked unavailable.`,
      href: "/admin/routes",
    });
  if (g.medicinesWithoutSupplier.length)
    items.push({
      key: "sup",
      text: `No supplier for: ${names(g.medicinesWithoutSupplier)}.`,
      href: "/admin/suppliers",
    });
  if (g.medicinesWithoutHistory.length)
    items.push({
      key: "hist",
      text: `No consumption history for: ${names(g.medicinesWithoutHistory)}.`,
      href: "/data#import",
    });
  if (g.insufficientEvidence.length)
    items.push({
      key: "evidence",
      text: `${g.insufficientEvidence.length} stocked facility-medicine pairs have too little history to forecast, so their risk is unknown, not low.`,
      href: "/foresight?risk=unknown",
    });
  if (g.staleFacilities.length)
    items.push({
      key: "stale",
      text: `Inventory reports are stale at: ${names(g.staleFacilities)}.`,
      href: "/admin/inventory",
    });
  if (g.batchesWithoutCost)
    items.push({
      key: "bcost",
      text: `${g.batchesWithoutCost} batches have no unit value; stock value is shown as unavailable.`,
      href: "/admin/inventory",
    });
  if (g.supplierItemsWithoutCost)
    items.push({
      key: "scost",
      text: `${g.supplierItemsWithoutCost} supplier items have no price; order cost is shown as unavailable.`,
      href: "/admin/suppliers",
    });
  if (g.routesWithoutCost)
    items.push({
      key: "rcost",
      text: `${g.routesWithoutCost} routes have no transport cost; transfer cost is shown as unavailable.`,
      href: "/admin/routes",
    });
  return (
    <section
      id="readiness"
      aria-labelledby="gaps"
      className="mb-6 rounded-panel border border-line bg-surface p-4"
    >
      <h2 id="gaps" className="mb-2 font-display text-lg font-semibold text-forest-900">
        Data gaps
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-600">
          {readiness.isEmpty
            ? "Nothing is recorded yet, so there is nothing to assess."
            : "No gaps found in the records LASTMILE checks."}
        </p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {items.map((i) => (
            <li key={i.key} className="flex flex-wrap items-baseline gap-2">
              <StatusBadge severity="warning">Gap</StatusBadge>
              <span>{i.text}</span>
              <Link href={i.href} className="text-forest-800 underline">
                Resolve
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
