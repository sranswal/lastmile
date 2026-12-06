/*
 * The CSV import contracts. Validation, the downloadable templates, and the field reference on the
 * Data page are all generated from these definitions, so they cannot drift apart.
 */

export const IMPORT_KINDS = [
  "facilities",
  "medicines",
  "suppliers",
  "supplier_items",
  "routes",
  "opening_stock",
  "consumption",
  "stock_count",
] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export interface ImportColumn {
  name: string;
  required: boolean;
  description: string;
  example: string;
}

export interface ImportContract {
  label: string;
  /** What applying the file does. */
  effect: string;
  /** Kinds that must be in place first. */
  dependsOn: ImportKind[];
  columns: ImportColumn[];
}

const yesNo = "yes or no";

export const IMPORT_CONTRACTS: Record<ImportKind, ImportContract> = {
  facilities: {
    label: "Facilities",
    effect:
      "Registers new facilities. Existing codes with identical details are skipped; different details are reported as conflicts and never overwritten.",
    dependsOn: [],
    columns: [
      { name: "code", required: true, description: "Short unique code", example: "DH-NORTH" },
      {
        name: "name",
        required: true,
        description: "Facility name",
        example: "North District Hospital",
      },
      {
        name: "type",
        required: true,
        description:
          "tertiary_hospital, district_hospital, sub_district_hospital, community_health_centre, primary_health_centre, or regional_warehouse",
        example: "district_hospital",
      },
      {
        name: "timezone",
        required: false,
        description: "IANA time zone; UTC if blank",
        example: "Asia/Kolkata",
      },
      {
        name: "map_x",
        required: false,
        description: "Schematic map position 0-100 (not geographic)",
        example: "40",
      },
      {
        name: "map_y",
        required: false,
        description: "Schematic map position 0-100",
        example: "55",
      },
    ],
  },
  medicines: {
    label: "Medicine catalogue",
    effect:
      "Registers new medicines. A medicine is one substance in one strength and form; quantities are counted in its unit.",
    dependsOn: [],
    columns: [
      { name: "code", required: true, description: "Short unique code", example: "AMOX-500-CAP" },
      { name: "name", required: true, description: "Display name", example: "Amoxicillin" },
      {
        name: "substance",
        required: true,
        description: "Active substance",
        example: "amoxicillin",
      },
      { name: "strength", required: true, description: "Strength", example: "500 mg" },
      { name: "form", required: true, description: "Dosage form", example: "capsule" },
      {
        name: "unit",
        required: true,
        description: "Base unit every quantity is counted in",
        example: "capsule",
      },
      {
        name: "criticality_tier",
        required: true,
        description: "1 life-saving, 2 essential, 3 routine (your organisation's classification)",
        example: "2",
      },
      { name: "storage", required: true, description: "ambient or cold_chain", example: "ambient" },
    ],
  },
  suppliers: {
    label: "Suppliers",
    effect: "Registers new suppliers.",
    dependsOn: [],
    columns: [
      { name: "code", required: true, description: "Short unique code", example: "CMS" },
      {
        name: "name",
        required: true,
        description: "Supplier name",
        example: "Central Medical Stores",
      },
    ],
  },
  supplier_items: {
    label: "Supplier items",
    effect: "Records which supplier can provide which medicine, with lead time and price.",
    dependsOn: ["suppliers", "medicines"],
    columns: [
      {
        name: "supplier_code",
        required: true,
        description: "An existing supplier code",
        example: "CMS",
      },
      {
        name: "medicine_code",
        required: true,
        description: "An existing medicine code",
        example: "AMOX-500-CAP",
      },
      {
        name: "lead_time_days",
        required: true,
        description: "Typical days from order to delivery (1-365)",
        example: "14",
      },
      {
        name: "unit_cost",
        required: false,
        description: "Price per base unit in the workspace currency; blank if unknown",
        example: "0.04",
      },
    ],
  },
  routes: {
    label: "Transport routes",
    effect: "Records transport links between facilities used for redistribution.",
    dependsOn: ["facilities"],
    columns: [
      {
        name: "from_facility_code",
        required: true,
        description: "An existing facility code",
        example: "DH-NORTH",
      },
      {
        name: "to_facility_code",
        required: true,
        description: "An existing facility code",
        example: "PHC-RIVER",
      },
      {
        name: "travel_hours",
        required: true,
        description: "Typical travel time in hours",
        example: "2.5",
      },
      {
        name: "transport_cost",
        required: false,
        description: "Cost per trip in the workspace currency; blank if unknown",
        example: "40",
      },
      {
        name: "cold_chain",
        required: true,
        description: `Can carry cold-chain medicines: ${yesNo}`,
        example: "no",
      },
      { name: "available", required: true, description: `Usable now: ${yesNo}`, example: "yes" },
      {
        name: "both_directions",
        required: true,
        description: `Also create the return route: ${yesNo}`,
        example: "yes",
      },
      { name: "note", required: false, description: "Disruption or access note", example: "" },
    ],
  },
  opening_stock: {
    label: "Opening stock",
    effect:
      "Records the batches each facility holds when it starts using LASTMILE, as opening entries in the inventory ledger. A batch already on record is never changed; use a stock count for corrections.",
    dependsOn: ["facilities", "medicines"],
    columns: [
      {
        name: "facility_code",
        required: true,
        description: "An existing facility code",
        example: "DH-NORTH",
      },
      {
        name: "medicine_code",
        required: true,
        description: "An existing medicine code",
        example: "AMOX-500-CAP",
      },
      {
        name: "batch_number",
        required: true,
        description: "Batch or lot number from the pack",
        example: "AX24117",
      },
      { name: "expiry_date", required: true, description: "YYYY-MM-DD", example: "2027-03-31" },
      {
        name: "quantity",
        required: true,
        description: "Whole units in the medicine's base unit",
        example: "1200",
      },
      {
        name: "unit_cost",
        required: false,
        description: "Value per unit; blank if unknown",
        example: "0.04",
      },
      {
        name: "status",
        required: false,
        description: "active (default), quarantined, recalled, or damaged",
        example: "active",
      },
    ],
  },
  consumption: {
    label: "Consumption history",
    effect:
      "Adds past daily dispensed quantities for forecasting. This is history only: it does not change stock on hand.",
    dependsOn: ["facilities", "medicines"],
    columns: [
      {
        name: "facility_code",
        required: true,
        description: "An existing facility code",
        example: "DH-NORTH",
      },
      {
        name: "medicine_code",
        required: true,
        description: "An existing medicine code",
        example: "AMOX-500-CAP",
      },
      {
        name: "date",
        required: true,
        description: "A past day, YYYY-MM-DD",
        example: "2026-01-14",
      },
      {
        name: "quantity",
        required: true,
        description: "Units dispensed that day (0 is a real zero)",
        example: "36",
      },
      {
        name: "status",
        required: true,
        description: "observed, or censored if stock ran out that day",
        example: "observed",
      },
    ],
  },
  stock_count: {
    label: "Stock count",
    effect:
      "Sets counted balances for batches already on record; each difference is a ledger adjustment.",
    dependsOn: ["opening_stock"],
    columns: [
      {
        name: "facility_code",
        required: true,
        description: "An existing facility code",
        example: "DH-NORTH",
      },
      {
        name: "medicine_code",
        required: true,
        description: "An existing medicine code",
        example: "AMOX-500-CAP",
      },
      {
        name: "batch_number",
        required: true,
        description: "A batch already on record",
        example: "AX24117",
      },
      {
        name: "counted_on_hand",
        required: true,
        description: "Units physically counted",
        example: "1150",
      },
    ],
  },
};

export const isImportKind = (k: unknown): k is ImportKind =>
  typeof k === "string" && (IMPORT_KINDS as readonly string[]).includes(k);
