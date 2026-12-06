/** User-facing labels kept in one place so the interface can be localized later. */

export const ROLE_LABEL: Record<string, string> = {
  network_administrator: "Network administrator",
  facility_administrator: "Facility administrator",
  inventory_operator: "Inventory operator",
  procurement_officer: "Procurement officer",
  transfer_approver: "Transfer approver",
  read_only_analyst: "Read-only analyst",
};

export const TRANSFER_STATUS_LABEL: Record<string, string> = {
  pending_approval: "Awaiting approval",
  reserved: "Approved, stock reserved",
  dispatched: "Dispatched",
  in_transit: "In transit (partly received)",
  delivered: "Delivered",
  reconciled: "Reconciled",
  rejected: "Rejected",
  cancelled: "Cancelled",
};
