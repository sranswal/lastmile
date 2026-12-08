import Link from "next/link";
import { notFound } from "next/navigation";
import { SandboxResultView } from "@/components/sandbox/result-view";
import { fmtDateTime } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { findShowcase, SHOWCASE, showcaseMatchesGuestRecords } from "@/server/analytics/showcase";
import { requireActor } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Precomputed scenario" };

/**
 * A scenario result precomputed by the Sandbox engine for the public demonstration. Nothing is
 * computed on this request; the page states that and shows how the result can be reproduced.
 */
export default async function ShowcasePage({ params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const s = findShowcase((await params).id);
  if (!s) notFound();
  const { currency } = await getSettings();
  const matches = showcaseMatchesGuestRecords();
  return (
    <>
      <section
        aria-labelledby="precomputed"
        className="mb-4 rounded-panel border border-info/30 bg-info-bg p-4 text-sm"
      >
        <h2 id="precomputed" className="font-display text-base font-semibold text-info">
          Precomputed simulation, not a live run
        </h2>
        <p className="mt-1 text-ink">
          This result was produced in advance by the LASTMILE Sandbox engine on the synthetic
          Aaranya network as of {fmtDateTime(SHOWCASE.dataset.referenceAt)}, so it loads instantly
          and uses no server time. It is a modelled outcome over simulated demand paths, not a
          prediction of real events.
        </p>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
          <div>
            <dt className="inline font-semibold">Dataset: </dt>
            <dd className="inline">
              {SHOWCASE.dataset.version}, seed {SHOWCASE.dataset.seed}
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold">Policy: </dt>
            <dd className="inline">{SHOWCASE.policyVersion}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Engine revision: </dt>
            <dd className="tabular inline">{SHOWCASE.engine}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Input fingerprint: </dt>
            <dd className="tabular inline">
              {SHOWCASE.inputFingerprint}{" "}
              {matches
                ? "(matches the current guest network)"
                : "(differs from the current guest network)"}
            </dd>
          </div>
        </dl>
        {!matches ? (
          <p role="alert" className="mt-2 font-semibold text-warning">
            The guest network has changed since this was computed, so its figures may not match the
            other pages. Regenerate with pnpm showcase:scenarios.
          </p>
        ) : null}
      </section>
      <SandboxResultView
        r={s.result}
        currency={currency}
        crumb={`Precomputed: ${s.title}`}
        rerun={
          <p className="mt-3 text-xs text-slate-600">
            Reproduce it by running the same preset ({s.result.scenario.paths} demand paths, seed{" "}
            {s.result.scenario.seed}) as a signed-in exploration member, or with{" "}
            <code className="font-mono">pnpm showcase:scenarios</code>.{" "}
            <Link href="/sandbox" className="underline">
              Back to Sandbox
            </Link>
          </p>
        }
      />
    </>
  );
}
