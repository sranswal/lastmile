import Link from "next/link";
import { SandboxResultView } from "@/components/sandbox/result-view";
import { runSandbox } from "@/server/analytics/sandbox";
import { scenarioFromForm } from "@/server/analytics/scenario-input";
import { getSettings, getSnapshot } from "@/server/analytics/load";
import { guestScenariosEnabled } from "@/server/auth/guest";
import { requireActor } from "@/server/auth/session";
import { allow, GUEST_LIMITS, measured, withinBudget } from "@/server/rate-limit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scenario preview" };

/**
 * An unsaved scenario run. Guests use this instead of saved runs: nothing is written, the result
 * exists only in this response, and scenario size and frequency are bounded.
 */
export default async function PreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const scenario = scenarioFromForm((k) => sp[k] ?? null);
  const message = (text: string) => (
    <section className="rounded-panel border border-line bg-surface p-4 text-sm">
      <p>{text}</p>
      <Link className="mt-2 inline-block underline" href="/sandbox">
        Back to Sandbox
      </Link>
    </section>
  );
  if (!scenario) return message("That scenario is not valid. Check its settings and try again.");
  if (actor.guest) {
    if (!guestScenariosEnabled())
      return message("Scenario runs are available to signed-in members on this deployment.");
    scenario.paths = Math.min(scenario.paths, GUEST_LIMITS.maxPaths);
    scenario.horizonDays = Math.min(scenario.horizonDays, GUEST_LIMITS.maxHorizonDays);
    if (
      !withinBudget(
        "guest-sim:time",
        GUEST_LIMITS.scenarioTimeShare,
        GUEST_LIMITS.scenarioBudgetWindowMs,
      )
    )
      return message(
        "This server is busy with other guest scenarios. Try again in a few minutes; the rest of LASTMILE remains available.",
      );
    if (
      !allow(`guest-sim:${actor.userId}`, GUEST_LIMITS.scenariosPer10Min, 600_000) ||
      !allow("guest-sim:all", GUEST_LIMITS.scenariosPerMinuteAllGuests, 60_000)
    )
      return message("Scenario runs are limited for guest sessions. Try again in a few minutes.");
  }
  const snapshot = await getSnapshot();
  const result = measured(actor.guest ? "guest-sim:time" : null, () =>
    runSandbox(snapshot.records, scenario, snapshot.policy),
  );
  const { currency } = await getSettings();
  return (
    <SandboxResultView
      r={result}
      currency={currency}
      crumb="Preview (not saved)"
      rerun={
        <p className="mt-3 text-xs text-slate-600">
          This preview is not saved.
          {actor.guest
            ? ` Guest runs are limited to ${GUEST_LIMITS.maxPaths} demand paths and ${GUEST_LIMITS.maxHorizonDays} days.`
            : ""}
        </p>
      }
    />
  );
}
