export type TransferStatus =
  | "pending_approval"
  | "reserved"
  | "dispatched"
  | "in_transit"
  | "delivered"
  | "reconciled"
  | "rejected"
  | "cancelled";

/**
 * Valid status moves. 'reserved' is the approved state: approval and reservation are one atomic
 * step, so no transfer is ever approved without its stock being held.
 */
export const TRANSITIONS: Record<TransferStatus, readonly TransferStatus[]> = {
  pending_approval: ["reserved", "rejected", "cancelled"],
  reserved: ["dispatched", "cancelled"],
  dispatched: ["in_transit", "delivered"],
  in_transit: ["delivered"],
  delivered: ["reconciled"],
  reconciled: [],
  rejected: [],
  cancelled: [],
};

/** Statuses in which a transfer still holds or moves stock. */
export const ACTIVE_STATUSES: readonly TransferStatus[] = [
  "pending_approval",
  "reserved",
  "dispatched",
  "in_transit",
];

/** Statuses whose outstanding units count as confirmed incoming supply for the recipient. */
export const SUPPLY_STATUSES: readonly TransferStatus[] = ["reserved", "dispatched", "in_transit"];

export type TransferErrorCode =
  | "NOT_FOUND"
  | "INVALID_TRANSITION"
  | "NOT_RECOMMENDED"
  | "STALE_PROPOSAL"
  | "DUPLICATE_ACTIVE_TRANSFER"
  | "SEPARATION_OF_DUTIES"
  | "INVALID_QUANTITY"
  | "NOTHING_TO_DISPATCH"
  | "OUT_OF_BALANCE";

export class TransferError extends Error {
  constructor(
    readonly code: TransferErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "TransferError";
  }
}

export function assertTransition(from: TransferStatus, to: TransferStatus): void {
  if (!TRANSITIONS[from].includes(to)) {
    throw new TransferError("INVALID_TRANSITION", `A transfer cannot move from ${from} to ${to}`);
  }
}
