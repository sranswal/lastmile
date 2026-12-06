/*
 * Authorization model. Roles are granted per workspace and, except for network administrators,
 * bound to one facility. Every privileged server operation calls `can` or `assertCan`; hiding a
 * button in the interface is never the control.
 */

export const ROLES = [
  "network_administrator",
  "facility_administrator",
  "inventory_operator",
  "procurement_officer",
  "transfer_approver",
  "read_only_analyst",
] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  "view",
  "transfer.propose",
  "transfer.approve",
  "transfer.cancel",
  "transfer.dispatch",
  "transfer.receive",
  "transfer.reconcile",
  "inventory.adjust",
  "procurement.manage",
  "order.receive",
  "users.invite",
  "policy.edit",
  /** Create and maintain facilities, medicines, suppliers, supplier items, and routes. */
  "network.manage",
] as const;
export type Action = (typeof ACTIONS)[number];

const ROLE_ACTIONS: Record<Role, readonly Action[]> = {
  network_administrator: ACTIONS,
  facility_administrator: [
    "view",
    "transfer.propose",
    "transfer.cancel",
    "transfer.reconcile",
    "users.invite",
  ],
  inventory_operator: [
    "view",
    "transfer.propose",
    "transfer.dispatch",
    "transfer.receive",
    "inventory.adjust",
    "order.receive",
  ],
  procurement_officer: ["view", "procurement.manage"],
  transfer_approver: ["view", "transfer.approve", "transfer.cancel"],
  read_only_analyst: ["view"],
};

export interface Grant {
  role: Role;
  /** Null for network-wide grants. */
  facilityId: string | null;
}

export interface Actor {
  userId: string;
  email: string;
  workspace: string;
  grants: Grant[];
  /** A guest exploring the in-memory simulated network. Never a member, never able to write. */
  guest?: boolean;
}

export class ForbiddenError extends Error {
  constructor(message = "You do not have permission to perform this action") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Roles a user can hand out when inviting. Facility administrators may only grant roles inside their facility. */
export function rolesGrantableBy(actor: Actor, facilityId: string | null): Role[] {
  if (can(actor, "users.invite", { facilityId })) {
    const isNetworkAdmin = actor.grants.some((g) => g.role === "network_administrator");
    if (isNetworkAdmin) return [...ROLES];
    return ROLES.filter((r) => r !== "network_administrator" && r !== "facility_administrator");
  }
  return [];
}

/**
 * Whether the actor holds `action` for the given facility. Actions that are not facility-specific
 * (`view`, `policy.edit`) pass no facility. A facility-scoped grant never covers another facility;
 * a network-wide grant covers all of them.
 */
export function can(
  actor: Actor,
  action: Action,
  scope: { facilityId?: string | null } = {},
): boolean {
  return actor.grants.some((g) => {
    if (!ROLE_ACTIONS[g.role].includes(action)) return false;
    if (g.facilityId === null) return true;
    if (action === "view") return true;
    return (
      scope.facilityId !== undefined &&
      scope.facilityId !== null &&
      g.facilityId === scope.facilityId
    );
  });
}

export function assertCan(
  actor: Actor,
  action: Action,
  scope: { facilityId?: string | null } = {},
): void {
  if (!can(actor, action, scope)) throw new ForbiddenError();
}
