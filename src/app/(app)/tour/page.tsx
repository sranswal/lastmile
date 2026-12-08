import Link from "next/link";
import { StartTourButton } from "@/components/tour/tour-bar";
import { getPlan, getProcurement, getRescue, getSnapshot } from "@/server/analytics/load";
import { SHOWCASE } from "@/server/analytics/showcase";
import { buildTour } from "@/server/analytics/tour";
import { requireActor } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Guided tour" };

/** An optional walk through one real shortage, from detection to explanation. */
export default async function TourPage() {
  const actor = await requireActor();
  const [snapshot, plan, procurement, rescue] = await Promise.all([
    getSnapshot(),
    getPlan(),
    getProcurement(),
    getRescue(),
  ]);
  const tour = buildTour(snapshot, plan, procurement, rescue, {
    precomputedScenarioId:
      actor.guest || snapshot.workspace !== "operational"
        ? (SHOWCASE.scenarios.find((s) => s.id === "oxytocin-surge")?.id ?? null)
        : null,
  });
  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Guided tour</h1>
        <p className="text-sm text-slate-600">
          Follow one predicted shortage from detection to a decision, through the real engines and
          records
          {tour.focus ? (
            <>
              : <span className="font-semibold text-ink">{tour.focus.medicine}</span> at{" "}
              <span className="font-semibold text-ink">{tour.focus.facility}</span>
            </>
          ) : null}
          .
        </p>
      </header>
      <ol className="mb-6 space-y-2">
        {tour.steps.map((s, i) => (
          <li key={s.module} className="rounded-panel border border-line bg-surface p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Step {i + 1}: {s.module}
            </p>
            <h2 className="font-display text-base font-semibold text-forest-900">
              <Link href={s.href} className="underline">
                {s.title}
              </Link>
            </h2>
            <p className="mt-1 text-sm">{s.finding}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <StartTourButton steps={tour.steps} />
        <Link href="/pulse" className="text-sm font-semibold text-forest-800 underline">
          Skip the tour and explore freely
        </Link>
      </div>
      <p className="mt-3 text-xs text-slate-600">
        The tour bar appears at the top of each page with Previous, Next, and Exit. Every figure is
        computed from the {snapshot.workspace === "operational" ? "workspace" : "synthetic"} records
        as of {snapshot.asOf}.
      </p>
    </>
  );
}
