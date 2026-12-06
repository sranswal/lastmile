import { addDays } from "../lib/dates";

export interface ProjectionBatch {
  id: number | string;
  /** Last usable calendar date. A batch is usable on its expiry date and unusable after it. */
  expiryDate: string;
  /** Units available to this facility (on hand minus reserved and quarantined). */
  units: number;
}

export interface ProjectionSupply {
  /** Optional identifier so a supply's own expiry loss can be told apart. */
  id?: string;
  quantity: number;
  /** Whole days after the as-of date on which the units become usable (0 = start of as-of day). */
  arrivalDay: number;
  expiryDate?: string;
}

export interface ExpiryLoss {
  batchId: number | string;
  units: number;
  /** Day offset on which the batch became unusable. */
  day: number;
}

export interface ProjectionResult {
  /** End-of-day units for day offsets 0..horizon-1. */
  endBalances: number[];
  /** Units usable at the start of the as-of day, after any roll-forward from stale data. */
  openingUnits: number;
  /** Fractional day offset (from the as-of day start) at which stock runs out, or null if not within the horizon. */
  stockoutDay: number | null;
  /** Demand that could not be met, summed over day offsets 0..horizon-1. */
  unmetUnits: number;
  expiryLosses: ExpiryLoss[];
}

const FAR_FUTURE = "9999-12-31";

/**
 * Day-by-day first-expiry-first-out inventory projection.
 *
 * `cumulativeDemand(t)` gives total demand t days after the projection start, so the same engine
 * serves the expected case (a straight line) and the pessimistic case (a steeper curve).
 * `elapsedDays` > 0 starts the projection that many days before `asOf`, rolling stale inventory
 * forward by expected demand. Supplies are never assumed to have arrived during that gap.
 */
export function projectInventory(args: {
  asOf: string;
  batches: ProjectionBatch[];
  supplies: ProjectionSupply[];
  cumulativeDemand: (t: number) => number;
  horizonDays: number;
  elapsedDays?: number;
}): ProjectionResult {
  const elapsed = Math.max(0, Math.floor(args.elapsedDays ?? 0));
  const live = args.batches
    .filter((b) => b.units > 0)
    .map((b) => ({ id: b.id, expiryDate: b.expiryDate, units: b.units }));
  const endBalances: number[] = [];
  const expiryLosses: ExpiryLoss[] = [];
  let stockoutDay: number | null = null;
  let unmet = 0;
  let opening = 0;

  const total = () => live.reduce((s, b) => s + b.units, 0);

  for (let i = 0; i < elapsed + args.horizonDays; i++) {
    const d = i - elapsed;
    const date = addDays(args.asOf, d);

    for (const s of args.supplies) {
      if (s.arrivalDay === d && s.quantity > 0) {
        live.push({
          id: s.id ?? `supply-${d}-${live.length}`,
          expiryDate: s.expiryDate ?? FAR_FUTURE,
          units: s.quantity,
        });
      }
    }
    for (const b of live) {
      if (b.units > 0 && b.expiryDate < date) {
        // Stock that had already expired before the as-of date is reported as expired, not as a projected loss.
        if (d >= 0 && b.expiryDate >= args.asOf)
          expiryLosses.push({ batchId: b.id, units: b.units, day: d });
        b.units = 0;
      }
    }
    if (d === 0) opening = total();

    const demand = Math.max(0, args.cumulativeDemand(i + 1) - args.cumulativeDemand(i));
    const available = total();
    let remaining = Math.min(demand, available);
    if (demand > available && stockoutDay === null) {
      stockoutDay = demand > 0 ? d + available / demand : d;
    }
    if (d >= 0) unmet += Math.max(0, demand - available);
    for (const b of [...live].sort((a, c) =>
      a.expiryDate < c.expiryDate ? -1 : a.expiryDate > c.expiryDate ? 1 : 0,
    )) {
      if (remaining <= 0) break;
      const take = Math.min(b.units, remaining);
      b.units -= take;
      remaining -= take;
    }
    if (d >= 0) endBalances.push(total());
  }
  return { endBalances, openingUnits: opening, stockoutDay, unmetUnits: unmet, expiryLosses };
}
