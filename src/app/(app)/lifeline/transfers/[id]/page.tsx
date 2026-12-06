import Link from "next/link";
import { notFound } from "next/navigation";
import {
  approveAction,
  cancelAction,
  dispatchAction,
  receiveAction,
  reconcileAction,
  rejectAction,
} from "@/app/actions/transfers";
import { ActionForm } from "@/components/lifeline/action-form";
import { PrintButton } from "@/components/ui/print-button";
import { TransferStatusBadge } from "@/components/lifeline/transfer-status";
import { DataStateTag } from "@/components/ui/data-state-tag";
import type { TransferProposal } from "@/domain/redistribution";
import { fmtDays, fmtDuration, fmtInt, fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { getTransfer } from "@/server/transfers/queries";
import { loadActivePolicy } from "@/server/policy/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transfer" };

const fmtTime = (d: Date | null) =>
  d ? `${d.toISOString().slice(0, 16).replace("T", " ")} UTC` : "Not yet";

const ACTION_LABEL: Record<string, string> = {
  "transfer.submitted": "Submitted for approval",
  "transfer.approved": "Approved",
  "transfer.reserved": "Stock reserved at donor",
  "transfer.rejected": "Rejected",
  "transfer.cancelled": "Cancelled",
  "transfer.dispatched": "Dispatched",
  "transfer.partially_received": "Partly received",
  "transfer.delivered": "Delivered",
  "transfer.reconciled": "Reconciled",
};

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireMember({ page: true });
  const data = await getTransfer(getPool(), actor.workspace, id);
  if (!data) notFound();
  const { transfer: t, lines, audit } = data;
  const proposal = data.proposal as TransferProposal;
  const unit = t.medicine.unit;
  const donor = { facilityId: t.donor.id };
  const recipient = { facilityId: t.recipient.id };
  const hidden = { transferId: t.id };
  const isProposer = t.proposedBy.id === actor.userId;

  const canApprove = t.status === "pending_approval" && can(actor, "transfer.approve", donor);
  const activePolicy = await loadActivePolicy(getPool(), actor.workspace);
  const policyChanged = t.status === "pending_approval" && t.policyVersion !== activePolicy.version;
  const canCancel =
    (t.status === "pending_approval" || t.status === "reserved") &&
    (can(actor, "transfer.cancel", donor) || can(actor, "transfer.cancel", recipient));
  const canDispatch = t.status === "reserved" && can(actor, "transfer.dispatch", donor);
  const canReceive =
    (t.status === "dispatched" || t.status === "in_transit") &&
    can(actor, "transfer.receive", recipient);
  const canReconcile =
    t.status === "delivered" &&
    (can(actor, "transfer.reconcile", donor) || can(actor, "transfer.reconcile", recipient));

  return (
    <>
      <nav aria-label="Breadcrumb" className="no-print mb-2 text-xs text-slate-600">
        <Link href="/lifeline" className="underline">
          Lifeline
        </Link>{" "}
        / Transfer {t.seq}
      </nav>
      {policyChanged ? (
        <p
          role="note"
          className="mb-4 rounded-control border border-warning/40 bg-warning-bg p-3 text-sm text-warning"
        >
          Proposed under policy {t.policyVersion}. Policy {activePolicy.version} is now active, so
          approval checks this transfer again under the current rules and refuses it if it no longer
          passes.
        </p>
      ) : null}{" "}
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            Transfer {t.seq}: {fmtInt(t.quantity)} {unit}s of {t.medicine.name}
          </h1>
          <p className="text-sm text-slate-600">
            {t.medicine.strength} · from {t.donor.name} to {t.recipient.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TransferStatusBadge status={t.status} />
          <DataStateTag
            state={t.status === "reconciled" || t.status === "delivered" ? "confirmed" : "forecast"}
          />
          <PrintButton label="Print authorization record" />
        </div>
      </header>
      {audit.length > 0 ? (
        <p
          role="status"
          className="mb-4 rounded-control border border-line bg-surface px-3 py-2 text-sm"
        >
          <span className="font-semibold">Latest update:</span>{" "}
          {ACTION_LABEL[audit[audit.length - 1]!.action] ?? audit[audit.length - 1]!.action} by{" "}
          {audit[audit.length - 1]!.actor}, {fmtTime(audit[audit.length - 1]!.at)}
        </p>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section
            aria-labelledby="summary"
            className="rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="summary" className="mb-2 font-display text-base font-semibold text-forest-900">
              Summary
            </h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
              <Fact label="Planned" value={`${fmtInt(t.quantity)} ${unit}s`} />
              <Fact label="Dispatched" value={`${fmtInt(t.dispatched)} ${unit}s`} />
              <Fact label="Received / lost" value={`${fmtInt(t.received)} / ${fmtInt(t.lost)}`} />
              <Fact
                label="Transit (estimate from route record)"
                value={fmtDuration(t.transitHours)}
              />
              <Fact label="Expected arrival" value={fmtTime(t.expectedArrival)} />
              <Fact
                label="Transport cost (estimate)"
                value={fmtMoney(t.transportCost, (await getSettings()).currency)}
              />
              <Fact label="Submitted by" value={t.proposedBy.email} />
              <Fact
                label="Decided by"
                value={t.decidedBy ? `${t.decidedBy.email}, ${fmtTime(t.decidedAt)}` : "Pending"}
              />
              <Fact label="Policy" value={t.policyVersion} />
            </dl>
            {t.decisionNote ? (
              <p className="mt-2 text-sm">
                <span className="font-semibold">Note:</span> {t.decisionNote}
              </p>
            ) : null}
          </section>

          <section
            aria-labelledby="evidence"
            className="rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="evidence" className="mb-2 font-display text-base font-semibold text-forest-900">
              Evidence at submission
            </h2>
            <p className="mb-2 text-xs text-slate-600">
              The recommendation as it was presented. Approval re-checks every constraint against
              current records.
            </p>
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-600">
                <tr>
                  <th scope="col" className="py-1 text-left font-normal">
                    Recipient (pessimistic)
                  </th>
                  <th scope="col" className="py-1 text-right font-normal">
                    Before
                  </th>
                  <th scope="col" className="py-1 text-right font-normal">
                    After
                  </th>
                </tr>
              </thead>
              <tbody className="tabular">
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Stockout
                  </th>
                  <td className="py-0.5 text-right">
                    {fmtDays(proposal.recipientBefore.pessimistic.stockoutDay, 28)}
                  </td>
                  <td className="py-0.5 text-right">
                    {fmtDays(proposal.recipientAfter.pessimistic.stockoutDay, 28)}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Unmet demand
                  </th>
                  <td className="py-0.5 text-right">
                    {fmtInt(proposal.recipientBefore.pessimistic.unmetUnits)}
                  </td>
                  <td className="py-0.5 text-right">
                    {fmtInt(proposal.recipientAfter.pessimistic.unmetUnits)}
                  </td>
                </tr>
              </tbody>
            </table>
            <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
              {proposal.rationale.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="lines"
            className="rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="lines" className="mb-2 font-display text-base font-semibold text-forest-900">
              Batches
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Batch quantities through the transfer</caption>
                <thead className="text-xs uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="py-1 pr-2">
                      Batch
                    </th>
                    <th scope="col" className="py-1 pr-2">
                      Expiry
                    </th>
                    <th scope="col" className="py-1 pr-2 text-right">
                      Planned
                    </th>
                    <th scope="col" className="py-1 pr-2 text-right">
                      Dispatched
                    </th>
                    <th scope="col" className="py-1 pr-2 text-right">
                      Received
                    </th>
                    <th scope="col" className="py-1 pr-2 text-right">
                      Lost
                    </th>
                    <th scope="col" className="py-1 text-right">
                      In transit
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-line">
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5 pr-2 font-mono text-xs">{l.batchNumber}</td>
                      <td className="py-1.5 pr-2">{l.expiryDate}</td>
                      <td className="py-1.5 pr-2 text-right">{fmtInt(l.quantity)}</td>
                      <td className="py-1.5 pr-2 text-right">{fmtInt(l.dispatched)}</td>
                      <td className="py-1.5 pr-2 text-right">{fmtInt(l.received)}</td>
                      <td className="py-1.5 pr-2 text-right">{fmtInt(l.lost)}</td>
                      <td className="py-1.5 text-right">{fmtInt(l.outstanding)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section
            aria-labelledby="history"
            className="rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="history" className="mb-2 font-display text-base font-semibold text-forest-900">
              Audit trail
            </h2>
            <ol className="space-y-1 text-sm">
              {audit.map((a) => (
                <li key={a.id} className="flex flex-wrap gap-x-2">
                  <span className="tabular text-slate-600">{fmtTime(a.at)}</span>
                  <span className="font-semibold">{ACTION_LABEL[a.action] ?? a.action}</span>
                  <span className="text-slate-600">by {a.actor}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside aria-label="Actions" className="no-print space-y-4">
          {canApprove ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Approval
              </h2>
              {isProposer ? (
                <p className="text-sm text-slate-600">
                  You submitted this transfer, so another approver must decide it.
                </p>
              ) : (
                <>
                  <p className="mb-2 text-sm text-slate-600">
                    Approving re-checks donor safety stock, batch eligibility, route, and the
                    recipient shortage against current records, then reserves the stock in the same
                    step.
                  </p>
                  <ActionForm
                    action={approveAction}
                    hidden={hidden}
                    submitLabel="Approve and reserve stock"
                    pendingLabel="Checking and reserving…"
                    confirm={`Approve and reserve ${t.quantity} ${unit}s at ${t.donor.name}?`}
                  >
                    <label className="block text-sm">
                      <span className="font-semibold">Note (optional)</span>
                      <textarea
                        name="note"
                        rows={2}
                        maxLength={1000}
                        className="mt-1 w-full rounded-control border border-line px-2 py-1"
                      />
                    </label>
                  </ActionForm>
                  <ActionForm
                    action={rejectAction}
                    hidden={hidden}
                    submitLabel="Reject"
                    tone="danger"
                    className="mt-3 border-t border-line pt-3"
                  >
                    <label className="block text-sm">
                      <span className="font-semibold">Reason for rejecting</span>
                      <textarea
                        name="note"
                        rows={2}
                        required
                        maxLength={1000}
                        className="mt-1 w-full rounded-control border border-line px-2 py-1"
                      />
                    </label>
                  </ActionForm>
                </>
              )}
            </section>
          ) : null}

          {canDispatch ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Dispatch
              </h2>
              <p className="mb-2 text-sm text-slate-600">
                Enter what is actually being shipped. Units not shipped return to the donor&apos;s
                available stock.
              </p>
              <ActionForm
                action={dispatchAction}
                hidden={hidden}
                submitLabel="Record dispatch"
                confirm="Record this shipment as dispatched?"
              >
                {lines.map((l) => (
                  <label key={l.id} className="block text-sm">
                    <span className="font-mono text-xs">{l.batchNumber}</span>{" "}
                    <span className="text-slate-600">(planned {l.quantity})</span>
                    <input
                      type="number"
                      name={`ship_${l.id}`}
                      min={0}
                      max={l.quantity}
                      defaultValue={l.quantity}
                      required
                      className="tabular mt-1 w-full rounded-control border border-line px-2 py-1"
                    />
                  </label>
                ))}
              </ActionForm>
            </section>
          ) : null}

          {canReceive ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">Receipt</h2>
              <p className="mb-2 text-sm text-slate-600">
                Count what arrived. Anything not counted or declared lost stays in transit.
              </p>
              <ActionForm action={receiveAction} hidden={hidden} submitLabel="Record receipt">
                {lines
                  .filter((l) => l.outstanding > 0)
                  .map((l) => (
                    <fieldset key={l.id} className="rounded-control border border-line p-2 text-sm">
                      <legend className="px-1 font-mono text-xs">
                        {l.batchNumber} ({l.outstanding} in transit)
                      </legend>
                      <label className="block">
                        Received
                        <input
                          type="number"
                          name={`recv_${l.id}`}
                          min={0}
                          max={l.outstanding}
                          defaultValue={l.outstanding}
                          className="tabular mt-1 w-full rounded-control border border-line px-2 py-1"
                        />
                      </label>
                      <label className="mt-1 block">
                        Lost or damaged
                        <input
                          type="number"
                          name={`lost_${l.id}`}
                          min={0}
                          max={l.outstanding}
                          defaultValue={0}
                          className="tabular mt-1 w-full rounded-control border border-line px-2 py-1"
                        />
                      </label>
                    </fieldset>
                  ))}
                <label className="block text-sm">
                  <span className="font-semibold">Loss or damage details</span>
                  <input
                    type="text"
                    name="lossReason"
                    maxLength={500}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : null}

          {canReconcile ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Reconcile
              </h2>
              <p className="mb-2 text-sm text-slate-600">
                Confirms every dispatched unit is received or declared lost and that both
                facilities&apos; balances match their ledgers.
              </p>
              <ActionForm
                action={reconcileAction}
                hidden={hidden}
                submitLabel="Reconcile transfer"
              />
            </section>
          ) : null}

          {canCancel ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">Cancel</h2>
              <ActionForm
                action={cancelAction}
                hidden={hidden}
                submitLabel="Cancel transfer"
                tone="danger"
                confirm="Cancel this transfer and release any reserved stock?"
              >
                <label className="block text-sm">
                  <span className="font-semibold">Reason</span>
                  <input
                    type="text"
                    name="note"
                    required
                    maxLength={1000}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : null}

          {!canApprove && !canDispatch && !canReceive && !canReconcile && !canCancel ? (
            <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
              No actions are available to you at this stage.
            </p>
          ) : null}
        </aside>
      </div>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="tabular font-semibold text-forest-900">{value}</dd>
    </div>
  );
}
