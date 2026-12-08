import { redirect } from "next/navigation";
import { withdrawAccessRequestAction } from "@/app/actions/access";
import { RequestAccessForm } from "@/components/access/request-access-form";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignOutLink } from "@/components/auth/sign-out-link";
import { SwitchToDemoButton } from "@/components/auth/switch-to-demo";
import { ROLE_LABEL } from "@/lib/labels";
import { listOwnRequests } from "@/server/auth/access-requests";
import { guestAccessEnabled } from "@/server/auth/guest";
import { getSession } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";
export const metadata = { title: "Request access" };

const WORKSPACE_LABEL = {
  exploration: "Exploration: the simulated training network",
  operational: "Operational: your network's real records",
} as const;

/**
 * For a verified account without workspace access: accept an invitation, request access, follow a
 * pending request, explore the public simulated network, or sign out. Nothing about any
 * workspace's facilities, members, or administrators is shown here.
 */
export default async function NoAccessPage() {
  const { user, actor } = await getSession();
  if (!user) redirect("/sign-in");
  if (actor) redirect("/pulse");
  if (user.status !== "active") {
    return (
      <AuthFrame title="Account disabled">
        <p className="text-sm text-slate-600">
          This account has been disabled. If you think this is a mistake, contact the person who
          gave you access.
        </p>
        <div className="mt-4">
          <SignOutLink />
        </div>
      </AuthFrame>
    );
  }
  const requests = await listOwnRequests(getPool(), user.userId);
  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending").slice(0, 3);
  const open = (["exploration", "operational"] as const)
    .filter((w) => !pending.some((p) => p.workspace === w))
    .map((w) => ({ value: w, label: WORKSPACE_LABEL[w] }));

  return (
    <AuthFrame
      title="Get access to LASTMILE"
      subtitle={`Signed in as ${user.email}. No workspace has granted you access yet.`}
    >
      {pending.length > 0 ? (
        <section aria-labelledby="pending" className="mb-5 rounded-control border border-line p-3">
          <h2 id="pending" className="font-display text-base font-semibold text-forest-900">
            Request pending
          </h2>
          <ul className="mt-1 space-y-2 text-sm">
            {pending.map((r) => (
              <li key={r.id}>
                <p>
                  {WORKSPACE_LABEL[r.workspace]}, sent {r.createdAt.toISOString().slice(0, 10)}. An
                  administrator will review it.
                </p>
                <form action={withdrawAccessRequestAction}>
                  <input type="hidden" name="requestId" value={r.id} />
                  <button type="submit" className="text-xs text-slate-600 underline">
                    Withdraw this request
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {decided.length > 0 ? (
        <section aria-labelledby="decided" className="mb-5 text-sm">
          <h2 id="decided" className="font-display text-base font-semibold text-forest-900">
            Earlier requests
          </h2>
          <ul className="mt-1 space-y-1">
            {decided.map((r) => (
              <li key={r.id} className="text-slate-600">
                {WORKSPACE_LABEL[r.workspace]}:{" "}
                {r.status === "rejected"
                  ? "declined"
                  : r.status === "withdrawn"
                    ? "withdrawn"
                    : `approved as ${ROLE_LABEL[r.grantedRole ?? ""] ?? r.grantedRole}`}
                {r.decisionNote ? `. Note: ${r.decisionNote}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="invited" className="mb-5 text-sm">
        <h2 id="invited" className="font-display text-base font-semibold text-forest-900">
          Have an invitation?
        </h2>
        <p className="text-slate-600">
          Open the link you were sent and sign in with this email. Access is added at once.
        </p>
      </section>

      {open.length > 0 ? (
        <section aria-labelledby="request" className="mb-5">
          <h2 id="request" className="mb-2 font-display text-base font-semibold text-forest-900">
            Request access
          </h2>
          <RequestAccessForm
            email={user.email}
            defaultName={user.displayName ?? ""}
            workspaces={open}
          />
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-sm">
        {guestAccessEnabled() ? <SwitchToDemoButton /> : null}
        <SignOutLink />
      </div>
    </AuthFrame>
  );
}
