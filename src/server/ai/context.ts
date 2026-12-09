import type { ToolContext } from "./tools";

const ROLE_NAME: Record<string, string> = {
  network_administrator: "network administrator",
  facility_administrator: "facility administrator",
  inventory_operator: "inventory operator",
  procurement_officer: "procurement officer",
  transfer_approver: "transfer approver",
  read_only_analyst: "read-only analyst",
};

/**
 * Who is asking, from the server-side session (never from the conversation): workspace, whether
 * its data is simulated, the date figures are evaluated at, and the user's roles and facilities.
 * It lets answers about "my facility" or "what can I approve" use the right scope.
 */
export function userContextNote(ctx: ToolContext): string {
  const names = new Map(ctx.snapshot.facilities.map((f) => [f.id, f.name]));
  const grants = ctx.actor.guest
    ? "a guest exploring the simulated network (read only)"
    : ctx.actor.grants
        .map(
          (g) =>
            `${ROLE_NAME[g.role] ?? g.role} ${g.facilityId ? `at ${names.get(g.facilityId) ?? "a facility"}` : "network-wide"}`,
        )
        .join("; ");
  const simulated = ctx.snapshot.workspace !== "operational";
  return [
    "Context for this conversation (from the signed-in session, not from the user):",
    `- Workspace: ${ctx.snapshot.workspace}${simulated ? " (simulated data)" : ""}.`,
    `- Figures are evaluated as of ${ctx.snapshot.asOf}.`,
    `- The user is ${grants || "a member with no roles"}.`,
    "- When the user says 'my facility', use their facility-scoped grants. Their roles decide what they may do in the application; you still cannot do anything for them.",
  ].join("\n");
}

/** The single facility a user is scoped to, if exactly one (used to resolve "my facility"). */
export function ownFacilityId(ctx: ToolContext): string | null {
  const ids = [
    ...new Set(ctx.actor.grants.map((g) => g.facilityId).filter((id): id is string => id !== null)),
  ];
  return ids.length === 1 ? ids[0]! : null;
}
