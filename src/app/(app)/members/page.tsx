import { disableUserAction } from "@/app/actions/members";
import { DecisionForm } from "@/components/access/decision-form";
import { InviteForm } from "@/components/members/invite-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { ROLE_LABEL } from "@/lib/labels";
import { listWorkspaceRequests, REQUESTABLE_ROLES } from "@/server/auth/access-requests";
import { rolesGrantableBy } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";
export const metadata = { title: "Members" };

export default async function MembersPage() {
  const actor = await requireMember({ page: true });
  const pool = getPool();
  const isNetworkAdmin = actor.grants.some((g) => g.role === "network_administrator");
  const adminFacilities = actor.grants
    .filter((g) => g.role === "facility_administrator")
    .map((g) => g.facilityId!);
  if (!isNetworkAdmin && adminFacilities.length === 0) {
    return (
      <>
        <h1 className="mb-2 font-display text-2xl font-bold text-forest-900">Members</h1>
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          Managing members needs a network or facility administrator role.
        </p>
      </>
    );
  }
  const facilities = await pool.query<{ id: string; name: string }>(
    "SELECT id, name FROM facility WHERE workspace = $1 ORDER BY name",
    [actor.workspace],
  );
  const allowed = facilities.rows.filter((f) => isNetworkAdmin || adminFacilities.includes(f.id));
  const roles = isNetworkAdmin
    ? rolesGrantableBy(actor, null)
    : rolesGrantableBy(actor, allowed[0]?.id ?? null);
  const members = await pool.query<{
    id: string;
    email: string;
    status: string;
    role: string;
    facility: string | null;
    facility_id: string | null;
  }>(
    `SELECT u.id, u.email, u.status, m.role, f.name AS facility, m.facility_id
       FROM membership m JOIN app_user u ON u.id = m.user_id LEFT JOIN facility f ON f.id = m.facility_id
      WHERE m.workspace = $1 ORDER BY u.email, m.role, f.name`,
    [actor.workspace],
  );
  const visible = members.rows.filter(
    (m) => isNetworkAdmin || (m.facility_id && adminFacilities.includes(m.facility_id)),
  );
  const invitations = await pool.query<{
    email: string;
    role: string;
    facility: string | null;
    expires_at: Date;
    accepted_at: Date | null;
    expired: boolean;
  }>(
    `SELECT i.email, i.role, f.name AS facility, i.expires_at, i.accepted_at, (i.expires_at < now()) AS expired FROM invitation i LEFT JOIN facility f ON f.id = i.facility_id
      WHERE i.workspace = $1 AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 20`,
    [actor.workspace],
  );

  const requests = isNetworkAdmin ? await listWorkspaceRequests(pool, actor) : [];
  const pendingRequests = requests.filter((r) => r.status === "pending");
  const decidedRequests = requests.filter((r) => r.status !== "pending").slice(0, 10);
  const activeFacilities = await pool.query<{ id: string; name: string }>(
    "SELECT id, name FROM facility WHERE workspace = $1 AND active ORDER BY name",
    [actor.workspace],
  );
  const grantRoles = REQUESTABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] ?? r }));

  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Members</h1>
        <p className="text-sm text-slate-600">
          People join by invitation or by an approved access request. Roles are checked on the
          server for every action.
        </p>
      </header>

      {isNetworkAdmin ? (
        <section
          aria-labelledby="requests"
          className="mb-6 rounded-panel border border-line bg-surface p-4"
        >
          <h2 id="requests" className="mb-1 font-display text-base font-semibold text-forest-900">
            Access requests{" "}
            <span className="tabular text-sm font-normal text-slate-600">
              ({pendingRequests.length} pending)
            </span>
          </h2>
          <p className="mb-3 text-xs text-slate-600">
            The requested role is only a hint. You choose the role and facility; approval cannot
            make anyone a network administrator, and you cannot decide your own request.
          </p>
          {pendingRequests.length === 0 ? (
            <p className="text-sm text-slate-600">No pending requests.</p>
          ) : (
            <ul className="divide-y divide-line">
              {pendingRequests.map((r) => (
                <li key={r.id} className="py-3">
                  <p className="text-sm">
                    <span className="font-semibold">{r.displayName}</span> · {r.email} ·{" "}
                    {r.organization}
                    {r.facilityNote ? ` · ${r.facilityNote}` : ""}
                  </p>
                  <p className="text-xs text-slate-600">
                    Asked for{" "}
                    {r.requestedRole === "unsure"
                      ? "no particular role"
                      : (ROLE_LABEL[r.requestedRole] ?? r.requestedRole)}{" "}
                    on {r.createdAt.toISOString().slice(0, 10)}
                  </p>
                  <p className="my-1 whitespace-pre-line text-sm">{r.reason}</p>
                  {r.userId === actor.userId ? (
                    <p className="text-xs text-slate-600">
                      This is your own request; another network administrator must decide it.
                    </p>
                  ) : activeFacilities.rows.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      Add a facility under Admin before approving: every non-administrator role is
                      bound to a facility.
                    </p>
                  ) : (
                    <DecisionForm
                      requestId={r.id}
                      requestedRole={r.requestedRole}
                      roles={grantRoles}
                      facilities={activeFacilities.rows}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {decidedRequests.length > 0 ? (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-slate-600">Recent decisions</summary>
              <ul className="mt-2 divide-y divide-line">
                {decidedRequests.map((r) => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                    <span>
                      {r.displayName} · {r.email}
                    </span>
                    <span className="text-xs text-slate-600">
                      {r.status === "approved"
                        ? `Approved: ${ROLE_LABEL[r.grantedRole ?? ""] ?? r.grantedRole} at ${r.grantedFacilityName}`
                        : r.status === "rejected"
                          ? "Declined"
                          : "Withdrawn"}{" "}
                      · {r.decidedAt?.toISOString().slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      <section
        aria-labelledby="invite"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <h2 id="invite" className="mb-2 font-display text-base font-semibold text-forest-900">
          Invite someone
        </h2>
        <InviteForm roles={roles} facilities={allowed} />
        <p className="mt-2 text-xs text-slate-600">
          The invited person signs in with this exact, verified email address. Invitations are
          single-use and expire after 72 hours.
        </p>
      </section>

      <section aria-labelledby="list" className="mb-6">
        <h2 id="list" className="mb-2 font-display text-base font-semibold text-forest-900">
          Members
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Members and their roles</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Email
                </th>
                <th scope="col" className="px-3 py-2">
                  Role
                </th>
                <th scope="col" className="px-3 py-2">
                  Facility
                </th>
                <th scope="col" className="px-3 py-2">
                  Account
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((m) => (
                <tr key={`${m.id}-${m.role}-${m.facility_id}`}>
                  <td className="px-3 py-2">{m.email}</td>
                  <td className="px-3 py-2">{ROLE_LABEL[m.role] ?? m.role}</td>
                  <td className="px-3 py-2">{m.facility ?? "Network-wide"}</td>
                  <td className="px-3 py-2">
                    {m.status !== "active" ? (
                      <StatusBadge severity="inactive">Disabled</StatusBadge>
                    ) : isNetworkAdmin && m.id !== actor.userId ? (
                      <form action={disableUserAction}>
                        <input type="hidden" name="userId" value={m.id} />
                        <button type="submit" className="text-critical underline">
                          Disable account
                        </button>
                      </form>
                    ) : (
                      <StatusBadge severity="healthy">Active</StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="invites">
        <h2 id="invites" className="mb-2 font-display text-base font-semibold text-forest-900">
          Recent invitations
        </h2>
        {invitations.rows.length === 0 ? (
          <p className="text-sm text-slate-600">None yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface text-sm">
            {invitations.rows.map((i, n) => (
              <li key={n} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                <span>
                  {i.email} · {ROLE_LABEL[i.role] ?? i.role} · {i.facility ?? "Network-wide"}
                </span>
                <span className="text-xs text-slate-600">
                  {i.accepted_at ? "Accepted" : i.expired ? "Expired" : "Pending"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
