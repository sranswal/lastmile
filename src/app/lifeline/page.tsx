import { RecipientPlanView } from "@/components/lifeline/recipient-plan";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { getPlan } from "@/server/analytics/load";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lifeline" };

export default async function LifelinePage() {
  const plan = await getPlan();
  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Lifeline</h1>
          <p className="text-sm text-slate-600">
            Redistribution recommendations for predicted shortages
          </p>
        </div>
        <p className="flex items-center gap-2 text-xs text-slate-600">
          <DataStateTag state="forecast" />
          <span>
            {plan.solver.method}. {plan.solver.note}
          </span>
        </p>
      </header>
      {plan.recipients.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          No stockouts are predicted, so no redistribution is recommended.
        </p>
      ) : (
        <div className="space-y-6">
          {plan.recipients.map((r) => (
            <RecipientPlanView key={`${r.recipient.id}-${r.medicine.id}`} plan={r} />
          ))}
        </div>
      )}
    </>
  );
}
