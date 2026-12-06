import type { Pool } from "pg";
import { DEFAULT_POLICY } from "../../domain/policy";
import type { NetworkSnapshot } from "./network";

/*
 * Data readiness: what the workspace holds, what is missing, and which intelligence can run on it.
 * Everything is derived from persisted records and the current snapshot; nothing is estimated.
 * Missing data is reported as missing, never as a healthy zero.
 */

export type StepStatus = "done" | "partial" | "todo";
export type CapabilityStatus = "ready" | "limited" | "blocked";

export interface SetupStep {
  id: "facilities" | "medicines" | "suppliers" | "routes" | "inventory" | "history" | "review";
  title: string;
  status: StepStatus;
  detail: string;
  href: string;
}

export interface Capability {
  id: "forecasting" | "redistribution" | "procurement" | "rescue" | "score" | "sandbox";
  label: string;
  status: CapabilityStatus;
  reason: string;
  href: string;
}

export interface Readiness {
  workspace: string;
  isEmpty: boolean;
  counts: {
    facilities: number;
    medicines: number;
    suppliers: number;
    supplierItems: number;
    routes: number;
    availableRoutes: number;
    batches: number;
    pairs: number;
    forecastablePairs: number;
  };
  steps: SetupStep[];
  gaps: {
    facilitiesWithoutInventory: string[];
    facilitiesWithoutRoutes: string[];
    medicinesWithoutSupplier: string[];
    medicinesWithoutHistory: string[];
    staleFacilities: string[];
    insufficientEvidence: { facility: string; medicine: string; observedDays: number }[];
    batchesWithoutCost: number;
    routesWithoutCost: number;
    supplierItemsWithoutCost: number;
    unavailableRoutes: number;
  };
  capabilities: Capability[];
  /** All six setup tasks are done. */
  complete: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function loadReadiness(
  pool: Pool,
  workspace: string,
  snapshot: NetworkSnapshot,
): Promise<Readiness> {
  const { rows } = await pool.query<{
    suppliers: number;
    supplier_items: number;
    items_no_cost: number;
    routes: number;
    available_routes: number;
    routes_no_cost: number;
    batches: number;
    batches_no_cost: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM supplier WHERE workspace = $1 AND active) AS suppliers,
       (SELECT count(*)::int FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id JOIN medicine m ON m.id = si.medicine_id
         WHERE s.workspace = $1 AND s.active AND si.active AND m.active) AS supplier_items,
       (SELECT count(*)::int FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id
         WHERE s.workspace = $1 AND s.active AND si.active AND si.unit_cost IS NULL) AS items_no_cost,
       (SELECT count(*)::int FROM route r JOIN facility a ON a.id = r.from_facility_id JOIN facility b ON b.id = r.to_facility_id
         WHERE a.workspace = $1 AND a.active AND b.active) AS routes,
       (SELECT count(*)::int FROM route r JOIN facility a ON a.id = r.from_facility_id JOIN facility b ON b.id = r.to_facility_id
         WHERE a.workspace = $1 AND a.active AND b.active AND r.available) AS available_routes,
       (SELECT count(*)::int FROM route r JOIN facility a ON a.id = r.from_facility_id
         WHERE a.workspace = $1 AND a.active AND r.transport_cost IS NULL) AS routes_no_cost,
       (SELECT count(*)::int FROM inventory_batch b JOIN facility f ON f.id = b.facility_id
         WHERE f.workspace = $1 AND f.active AND b.on_hand > 0) AS batches,
       (SELECT count(*)::int FROM inventory_batch b JOIN facility f ON f.id = b.facility_id
         WHERE f.workspace = $1 AND f.active AND b.on_hand > 0 AND b.unit_cost IS NULL) AS batches_no_cost`,
    [workspace],
  );
  const r = rows[0]!;
  const facilities = snapshot.facilities;
  const medicines = snapshot.medicines;
  const pairs = snapshot.pairs;

  const withInventory = new Set<string>();
  for (const [k, list] of snapshot.batches)
    if (list.some((b) => b.onHand > 0)) withInventory.add(k.split("|")[0]!);
  const connected = new Set<string>();
  for (const rt of snapshot.routes)
    if (rt.available) {
      connected.add(rt.fromFacilityId);
      connected.add(rt.toFacilityId);
    }
  const supplied = new Set(
    [...snapshot.suppliers.entries()].filter(([, s]) => s.length > 0).map(([id]) => id),
  );
  const withHistory = new Set<string>();
  for (const [k, obs] of snapshot.records.observations)
    if (obs.length > 0) withHistory.add(k.split("|")[1]!);
  // Only medicines that are stocked or have history somewhere need a supplier or history.
  const usedMedicines = medicines.filter((m) => pairs.some((p) => p.medicine.id === m.id));
  const forecastable = pairs.filter((p) => p.assessment.demand.evidence !== "insufficient");
  const insufficient = pairs.filter((p) => p.assessment.demand.evidence === "insufficient");
  const staleFacilities = facilities.filter((f) =>
    pairs.some((p) => p.facility.id === f.id && p.assessment.freshness.state === "stale"),
  );

  const gaps = {
    facilitiesWithoutInventory: facilities
      .filter((f) => !withInventory.has(f.id))
      .map((f) => f.name),
    facilitiesWithoutRoutes:
      facilities.length > 1
        ? facilities.filter((f) => !connected.has(f.id)).map((f) => f.name)
        : [],
    medicinesWithoutSupplier: usedMedicines.filter((m) => !supplied.has(m.id)).map((m) => m.name),
    medicinesWithoutHistory: usedMedicines.filter((m) => !withHistory.has(m.id)).map((m) => m.name),
    staleFacilities: staleFacilities.map((f) => f.name),
    insufficientEvidence: insufficient.map((p) => ({
      facility: p.facility.name,
      medicine: p.medicine.name,
      observedDays: p.assessment.demand.observedDays,
    })),
    batchesWithoutCost: r.batches_no_cost,
    routesWithoutCost: r.routes_no_cost,
    supplierItemsWithoutCost: r.items_no_cost,
    unavailableRoutes: r.routes - r.available_routes,
  };

  const status = (done: number, total: number): StepStatus =>
    total > 0 && done >= total ? "done" : done > 0 ? "partial" : "todo";

  const steps: SetupStep[] = [
    {
      id: "facilities",
      title: "Register healthcare facilities",
      status: facilities.length >= 2 ? "done" : facilities.length === 1 ? "partial" : "todo",
      detail:
        facilities.length === 0
          ? "No facilities yet."
          : facilities.length === 1
            ? "1 facility. Redistribution needs at least two."
            : `${plural(facilities.length, "active facility", "active facilities")}.`,
      href: "/admin/facilities",
    },
    {
      id: "medicines",
      title: "Configure the medicine catalogue",
      status: medicines.length > 0 ? "done" : "todo",
      detail:
        medicines.length === 0
          ? "No medicines yet."
          : `${plural(medicines.length, "medicine")} in the catalogue.`,
      href: "/admin/medicines",
    },
    {
      id: "suppliers",
      title: "Configure suppliers and what they supply",
      status:
        r.supplier_items === 0
          ? "todo"
          : gaps.medicinesWithoutSupplier.length === 0 && medicines.length > 0
            ? "done"
            : "partial",
      detail:
        r.supplier_items === 0
          ? "No supplier items yet. Procurement recommendations need supplier lead times."
          : gaps.medicinesWithoutSupplier.length
            ? `No supplier for ${gaps.medicinesWithoutSupplier.join(", ")}.`
            : `${plural(r.suppliers, "supplier")}, ${plural(r.supplier_items, "supplier item")}.`,
      href: "/admin/suppliers",
    },
    {
      id: "routes",
      title: "Establish transport routes",
      status:
        facilities.length < 2
          ? "todo"
          : status(facilities.length - gaps.facilitiesWithoutRoutes.length, facilities.length),
      detail:
        facilities.length < 2
          ? "Routes connect two or more facilities."
          : gaps.facilitiesWithoutRoutes.length
            ? `No available route for ${gaps.facilitiesWithoutRoutes.join(", ")}.`
            : `${plural(r.available_routes, "available route")}${gaps.unavailableRoutes ? `, ${gaps.unavailableRoutes} closed` : ""}.`,
      href: "/admin/routes",
    },
    {
      id: "inventory",
      title: "Record opening inventory",
      status: status(facilities.length - gaps.facilitiesWithoutInventory.length, facilities.length),
      detail:
        facilities.length === 0
          ? "Register facilities first."
          : gaps.facilitiesWithoutInventory.length
            ? `No stock on record at ${gaps.facilitiesWithoutInventory.join(", ")}.`
            : `${plural(r.batches, "batch", "batches")} on hand.`,
      href: "/admin/inventory",
    },
    {
      id: "history",
      title: "Import or record consumption history",
      status: status(forecastable.length, pairs.length),
      detail:
        pairs.length === 0
          ? "Record inventory first."
          : insufficient.length
            ? `${plural(insufficient.length, "stocked medicine")} with fewer than ${DEFAULT_POLICY.minObservedDays} observed days of history.`
            : `All ${plural(pairs.length, "stocked medicine")} have enough history to forecast.`,
      href: "/data#import",
    },
  ];
  const complete = steps.every((s) => s.status === "done");
  steps.push({
    id: "review",
    title: "Review data readiness",
    status: complete ? "done" : "todo",
    detail: complete
      ? "Every setup task is complete. Remaining gaps are listed below."
      : "Complete the tasks above, then review the gaps below.",
    href: "/admin#readiness",
  });

  const cap = (
    id: Capability["id"],
    label: string,
    href: string,
    blocked: string | null,
    limited: string | null,
    ready: string,
  ): Capability => ({
    id,
    label,
    href,
    status: blocked ? "blocked" : limited ? "limited" : "ready",
    reason: blocked ?? limited ?? ready,
  });
  const noForecast =
    pairs.length === 0
      ? "Needs inventory and consumption history."
      : forecastable.length === 0
        ? `Needs at least ${DEFAULT_POLICY.minObservedDays} observed days of consumption per medicine.`
        : null;
  const capabilities: Capability[] = [
    cap(
      "forecasting",
      "Stockout forecasting",
      "/foresight",
      noForecast,
      insufficient.length
        ? `${insufficient.length} of ${pairs.length} stocked medicines lack history.`
        : null,
      `${forecastable.length} facility-medicine pairs forecast.`,
    ),
    cap(
      "redistribution",
      "Redistribution",
      "/lifeline",
      facilities.length < 2
        ? "Needs at least two facilities."
        : r.available_routes === 0
          ? "Needs at least one available route."
          : noForecast,
      gaps.facilitiesWithoutRoutes.length
        ? `${gaps.facilitiesWithoutRoutes.length} facilities have no available route.`
        : null,
      "Transfers can be planned between connected facilities.",
    ),
    cap(
      "procurement",
      "Procurement recommendations",
      "/source",
      r.supplier_items === 0 ? "Needs supplier items with lead times." : noForecast,
      gaps.medicinesWithoutSupplier.length
        ? `No supplier for ${gaps.medicinesWithoutSupplier.length} stocked medicines; a ${DEFAULT_POLICY.defaultLeadTimeDays}-day lead time is assumed.`
        : gaps.supplierItemsWithoutCost
          ? `${gaps.supplierItemsWithoutCost} supplier items have no price; order costs show as unavailable.`
          : null,
      "Order timing and quantities can be recommended.",
    ),
    cap(
      "rescue",
      "Expiry rescue",
      "/rescue",
      r.batches === 0
        ? "Needs batches with expiry dates."
        : facilities.length < 2 || r.available_routes === 0
          ? "Needs routes between facilities."
          : noForecast,
      null,
      "Batches likely to expire unused can be matched to other facilities.",
    ),
    cap(
      "score",
      "Medicine Security Score",
      "/network",
      noForecast,
      insufficient.length
        ? "Scores cover only medicines with enough history; coverage is shown."
        : null,
      "Facility scores can be computed.",
    ),
    cap(
      "sandbox",
      "Scenario simulation",
      "/sandbox",
      noForecast,
      null,
      "Scenarios can be run on a copy of current records.",
    ),
  ];

  return {
    workspace,
    isEmpty: facilities.length === 0 && medicines.length === 0,
    counts: {
      facilities: facilities.length,
      medicines: medicines.length,
      suppliers: r.suppliers,
      supplierItems: r.supplier_items,
      routes: r.routes,
      availableRoutes: r.available_routes,
      batches: r.batches,
      pairs: pairs.length,
      forecastablePairs: forecastable.length,
    },
    steps,
    gaps,
    capabilities,
    complete,
  };
}
