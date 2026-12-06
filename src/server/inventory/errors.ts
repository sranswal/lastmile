export type InventoryErrorCode =
  | "INVALID_INPUT"
  | "BATCH_NOT_FOUND"
  | "BATCH_NOT_ELIGIBLE"
  | "BATCH_EXPIRED"
  | "INSUFFICIENT_AVAILABLE"
  | "INSUFFICIENT_UNCOMMITTED"
  | "RESERVATION_NOT_FOUND"
  | "RESERVATION_NOT_ACTIVE"
  | "QUANTITY_EXCEEDS_RESERVATION"
  | "IDEMPOTENCY_CONFLICT"
  | "DUPLICATE_BATCH"
  | "BATCH_RESERVED";

/** A domain-level rejection. The surrounding transaction is rolled back. */
export class InventoryError extends Error {
  constructor(
    readonly code: InventoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "InventoryError";
  }
}
