/*
 * Situations built into the simulated network. They only shape the *records* (consumption history,
 * batch balances, orders, routes). Nothing here tells the application what to conclude: shortages,
 * donors, and infeasible cases are discovered by the forecasting and allocation engines.
 *
 * Day offsets are relative to the seed anchor date (0 = anchor, -1 = yesterday).
 */

export interface PairProfile {
  /** Demand multiplier that ramps in over 7 days from `startOff`. */
  surge?: { startOff: number; multiplier: number };
  /** Days of current demand on hand at the anchor, before outgoing reservations. */
  targetCoverDays?: number;
  /** Stock received on the first day of history, in days of demand. */
  initialCoverDays?: number;
  /** Move (number) or drop (null) a scheduled routine receipt, keyed by its day offset. */
  receiptOverrides?: Record<number, number | null>;
  /** Fixed quantity for the latest receipt instead of deriving it from targetCoverDays. */
  tuningQty?: number;
  /** Expiry (day offset from anchor) of the latest receipt. */
  tuningExpiryOff?: number;
  /** Additional batches that exist on hand. `noConsume` batches are held aside (expired or on hold). */
  extraBatches?: {
    off: number;
    qty: number;
    expiryOff: number;
    status?: "active" | "quarantined" | "recalled" | "damaged";
    noConsume?: boolean;
  }[];
  /** Outstanding order. `null` means none; omit for the generator's routine pattern. */
  po?: { qty: number; expectedOff: number; status: "confirmed" | "delayed" } | null;
  /** Inclusive day-offset ranges with no consumption records (data gaps). */
  missing?: [number, number][];
  /** First day the facility has records for this medicine. */
  firstOff?: number;
  /** Seasonal demand: multiplier 1 ± amplitude over `periodDays`, highest at day offset `peakOff`. */
  seasonal?: { amplitude: number; peakOff: number; periodDays: number };
  /** Dispensed on only a share of days (same mean demand, concentrated on fewer days). */
  intermittent?: { activeShare: number };
}

export const FACILITY_STALE_DAYS: Record<string, number> = {
  // Elmstead has not reported inventory for 19 days.
  "SIM-PHC5": 19,
};

export const PAIR_PROFILES: Record<string, PairProfile> = {
  // Riverbend CHC: oxytocin demand is rising and the only open order arrives after projected depletion.
  "SIM-CHC1:OXY": {
    surge: { startOff: -18, multiplier: 1.9 },
    targetCoverDays: 5,
    po: { qty: 60, expectedOff: 17, status: "confirmed" },
  },
  // Lakeside CHC competes for the same oxytocin donors.
  "SIM-CHC3:OXY": {
    surge: { startOff: -14, multiplier: 1.6 },
    targetCoverDays: 7,
    po: null,
  },
  // Oxytocin holders with limited headroom beyond their own needs.
  "SIM-DH:OXY": { targetCoverDays: 38, po: null },
  "SIM-HUB:OXY": { targetCoverDays: 35, po: null },
  "SIM-SDH1:OXY": { targetCoverDays: 40, po: null },
  "SIM-SDH2:OXY": { targetCoverDays: 38, po: null },

  // Birchwood PHC: a supply gap in the history left it without paracetamol for about two weeks.
  "SIM-PHC2:PCM": {
    initialCoverDays: 28,
    receiptOverrides: { "-90": -74 },
    targetCoverDays: 35,
  },

  // Westmere SDH holds a large batch of atorvastatin that expires before it can be fully used.
  "SIM-SDH2:ATV": { tuningQty: 3000, tuningExpiryOff: 38, po: null },
  "SIM-CHC2:ATV": { targetCoverDays: 20, po: null },

  // Hillcrest CHC is short of amoxicillin capsules. The district hospital's surplus is the
  // suspension form, which is not interchangeable.
  "SIM-CHC2:AMXC": { targetCoverDays: 6, po: null },
  "SIM-DH:AMXS": { targetCoverDays: 90, po: null },

  // Cedar Flats PHC: ORS demand surge, and direct routes from the hub and district hospital are closed.
  "SIM-PHC3:ORS": {
    surge: { startOff: -12, multiplier: 2.2 },
    targetCoverDays: 7,
    po: null,
  },

  // Hillcrest CHC: the gentamicin order is delayed with no reliable arrival date.
  "SIM-CHC2:GEN": {
    targetCoverDays: 7,
    po: { qty: 300, expectedOff: -4, status: "delayed" },
  },

  // Lakeside CHC is nearly out of insulin and the cold-chain route is slow.
  "SIM-CHC3:INS": { targetCoverDays: 1.5, po: null },

  // The district hospital looks well stocked on ceftriaxone but its own demand is climbing.
  "SIM-DH:CEF": {
    surge: { startOff: -14, multiplier: 1.7 },
    targetCoverDays: 30,
    po: null,
  },
  "SIM-SDH1:CEF": { targetCoverDays: 4, po: null },

  // Stock that must never be allocated.
  "SIM-CHC1:PCM": {
    extraBatches: [{ off: -120, qty: 600, expiryOff: -12, noConsume: true }],
  },
  "SIM-SDH1:AMXC": {
    extraBatches: [{ off: -60, qty: 900, expiryOff: 400, status: "quarantined", noConsume: true }],
  },

  // Ashgrove PHC began stocking folic acid combination tablets only days ago.
  "SIM-PHC1:FEF": { firstOff: -6, initialCoverDays: 30, po: null },

  // Eastbrook SDH did not report metformin consumption for ten days.
  "SIM-SDH1:MET": { missing: [[-45, -36]] },
};

export interface RouteOverride {
  available?: boolean;
  extraHours?: number;
  note: string;
}

/** Keys are "FROM>TO" facility codes. Disruptions apply to the directed link. */
export const ROUTE_OVERRIDES: Record<string, RouteOverride> = {
  "SIM-HUB>SIM-PHC3": { available: false, note: "Road flooded" },
  "SIM-PHC3>SIM-HUB": { available: false, note: "Road flooded" },
  "SIM-DH>SIM-PHC3": { available: false, note: "Road flooded" },
  "SIM-PHC3>SIM-DH": { available: false, note: "Road flooded" },
  "SIM-HUB>SIM-CHC3": { extraHours: 4, note: "Road works" },
  "SIM-CHC3>SIM-HUB": { extraHours: 4, note: "Road works" },
};
