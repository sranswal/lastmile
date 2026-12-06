import type { Policy } from "./policy";

export type DeadlineState =
  "sufficient_window" | "action_soon" | "immediate" | "window_missed" | "unavailable";

export interface DeadlineInput {
  /** Hours from now until the pessimistic stockout estimate, or null when no defensible estimate exists. */
  hoursToPessimisticStockout: number | null;
  /** Hours the intervention takes from the moment it is started: approval, preparation, and transit or supplier lead time. */
  approvalHours: number;
  dispatchPrepHours: number;
  /** Transit time for a transfer, or supplier lead time for procurement. Counted once. */
  deliveryHours: number;
  bufferHours: number;
}

export interface Deadline {
  state: DeadlineState;
  /** Hours from now by which the intervention must be started. Negative when already missed. */
  hoursRemaining: number | null;
  /** Total hours the intervention needs, buffer included. */
  requiredHours: number;
  explanation: string;
}

/**
 * Latest safe start for an intervention.
 *
 *   deadline = pessimistic stockout time - (approval + preparation + delivery + buffer)
 *
 * Each component is counted once. A deadline exactly equal to zero remaining hours is "immediate"
 * (still achievable); only strictly negative remaining time is "window_missed".
 */
export function interventionDeadline(input: DeadlineInput, policy: Policy): Deadline {
  const requiredHours =
    input.approvalHours + input.dispatchPrepHours + input.deliveryHours + input.bufferHours;
  if (input.hoursToPessimisticStockout === null) {
    return {
      state: "unavailable",
      hoursRemaining: null,
      requiredHours,
      explanation: "No defensible stockout estimate is available, so no deadline can be stated.",
    };
  }
  const remaining = input.hoursToPessimisticStockout - requiredHours;
  const state: DeadlineState =
    remaining < 0
      ? "window_missed"
      : remaining < policy.soonWindowHours
        ? "immediate"
        : remaining < policy.sufficientWindowHours
          ? "action_soon"
          : "sufficient_window";
  const explanation =
    state === "window_missed"
      ? `The intervention needs about ${round1(requiredHours)} h but the pessimistic stockout is ${round1(input.hoursToPessimisticStockout)} h away. It cannot arrive before the modeled stockout.`
      : `Start within ${round1(remaining)} h. The intervention needs about ${round1(requiredHours)} h before the pessimistic stockout in ${round1(input.hoursToPessimisticStockout)} h.`;
  return { state, hoursRemaining: remaining, requiredHours, explanation };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
