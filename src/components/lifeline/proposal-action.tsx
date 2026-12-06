import Link from "next/link";
import { submitProposalAction } from "@/app/actions/transfers";
import type { TransferProposal } from "@/domain/redistribution";
import { can, type Actor } from "@/server/auth/permissions";
import type { TransferSummary } from "@/server/transfers/queries";
import { ActionForm } from "./action-form";
import { TransferStatusBadge } from "./transfer-status";

/** The workflow control under a recommendation: link to an existing transfer, a submit form, or nothing. */
export function ProposalAction({
  proposal: p,
  actor,
  active,
}: {
  proposal: TransferProposal;
  actor: Actor;
  active: TransferSummary[];
}) {
  const existing = active.find(
    (t) =>
      t.donor.id === p.donor.id &&
      t.recipient.id === p.recipient.id &&
      t.medicine.id === p.medicine.id &&
      ["pending_approval", "reserved"].includes(t.status),
  );
  if (existing) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <TransferStatusBadge status={existing.status} />
        <Link
          className="font-semibold text-forest-900 underline"
          href={`/lifeline/transfers/${existing.id}`}
        >
          Transfer {existing.seq}
        </Link>
      </p>
    );
  }
  const allowed =
    can(actor, "transfer.propose", { facilityId: p.recipient.id }) ||
    can(actor, "transfer.propose", { facilityId: p.donor.id });
  if (!allowed)
    return (
      <p className="text-xs text-slate-600">
        Submitting needs an operator or administrator role at the donor or recipient.
      </p>
    );
  return (
    <ActionForm
      action={submitProposalAction}
      hidden={{ proposalId: p.id }}
      submitLabel="Submit for approval"
      pendingLabel="Submitting…"
    />
  );
}
