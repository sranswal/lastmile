/*
 * Fictional district network used for simulated data. Names, quantities, prices, and lead times are
 * invented for demonstration. Criticality tiers are simulated operational defaults, not clinical
 * standards.
 */

export type FacilityType =
  | "regional_warehouse"
  | "district_hospital"
  | "sub_district_hospital"
  | "community_health_centre"
  | "primary_health_centre";

export interface FacilitySpec {
  code: string;
  name: string;
  type: FacilityType;
  x: number;
  y: number;
  /** Demand relative to a district hospital (1.0). */
  scale: number;
}

export const FACILITIES: FacilitySpec[] = [
  {
    code: "SIM-HUB",
    name: "Northfield District Medicine Hub",
    type: "regional_warehouse",
    x: 50,
    y: 50,
    scale: 2.5,
  },
  {
    code: "SIM-DH",
    name: "Northfield District Hospital",
    type: "district_hospital",
    x: 58,
    y: 44,
    scale: 1,
  },
  {
    code: "SIM-SDH1",
    name: "Eastbrook Sub-district Hospital",
    type: "sub_district_hospital",
    x: 80,
    y: 30,
    scale: 0.45,
  },
  {
    code: "SIM-SDH2",
    name: "Westmere Sub-district Hospital",
    type: "sub_district_hospital",
    x: 20,
    y: 35,
    scale: 0.45,
  },
  {
    code: "SIM-CHC1",
    name: "Riverbend Community Health Centre",
    type: "community_health_centre",
    x: 72,
    y: 62,
    scale: 0.22,
  },
  {
    code: "SIM-CHC2",
    name: "Hillcrest Community Health Centre",
    type: "community_health_centre",
    x: 38,
    y: 70,
    scale: 0.22,
  },
  {
    code: "SIM-CHC3",
    name: "Lakeside Community Health Centre",
    type: "community_health_centre",
    x: 88,
    y: 70,
    scale: 0.22,
  },
  {
    code: "SIM-PHC1",
    name: "Ashgrove Primary Health Centre",
    type: "primary_health_centre",
    x: 62,
    y: 18,
    scale: 0.08,
  },
  {
    code: "SIM-PHC2",
    name: "Birchwood Primary Health Centre",
    type: "primary_health_centre",
    x: 30,
    y: 15,
    scale: 0.08,
  },
  {
    code: "SIM-PHC3",
    name: "Cedar Flats Primary Health Centre",
    type: "primary_health_centre",
    x: 10,
    y: 55,
    scale: 0.08,
  },
  {
    code: "SIM-PHC4",
    name: "Dunmore Primary Health Centre",
    type: "primary_health_centre",
    x: 45,
    y: 88,
    scale: 0.08,
  },
  {
    code: "SIM-PHC5",
    name: "Elmstead Primary Health Centre",
    type: "primary_health_centre",
    x: 92,
    y: 48,
    scale: 0.08,
  },
];

export interface MedicineSpec {
  code: string;
  name: string;
  substance: string;
  strength: string;
  form: string;
  unit: string;
  tier: 1 | 2 | 3;
  storage: "ambient" | "cold_chain";
  /** Typical daily dispensing at a district hospital, in base units. */
  dhDaily: number;
  unitCost: number;
  shelfLifeDays: number;
  carriedBy: FacilityType[];
}

const ALL: FacilityType[] = [
  "regional_warehouse",
  "district_hospital",
  "sub_district_hospital",
  "community_health_centre",
  "primary_health_centre",
];
const UP_TO_CHC = ALL.slice(0, 4);
const UP_TO_SDH = ALL.slice(0, 3);

export const MEDICINES: MedicineSpec[] = [
  {
    code: "OXY",
    name: "Oxytocin injection",
    substance: "oxytocin",
    strength: "10 IU/mL",
    form: "injection",
    unit: "ampoule",
    tier: 1,
    storage: "cold_chain",
    dhDaily: 14,
    unitCost: 0.9,
    shelfLifeDays: 365,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "INS",
    name: "Insulin human (soluble)",
    substance: "insulin human",
    strength: "100 IU/mL, 10 mL",
    form: "injection",
    unit: "vial",
    tier: 1,
    storage: "cold_chain",
    dhDaily: 6,
    unitCost: 4.5,
    shelfLifeDays: 540,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "SAL",
    name: "Salbutamol inhaler",
    substance: "salbutamol",
    strength: "100 mcg/dose, 200 doses",
    form: "inhaler",
    unit: "inhaler",
    tier: 1,
    storage: "ambient",
    dhDaily: 8,
    unitCost: 1.8,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "MGS",
    name: "Magnesium sulfate injection",
    substance: "magnesium sulfate",
    strength: "50%, 10 mL",
    form: "injection",
    unit: "ampoule",
    tier: 1,
    storage: "ambient",
    dhDaily: 10,
    unitCost: 0.6,
    shelfLifeDays: 720,
    carriedBy: UP_TO_SDH,
  },
  {
    code: "CEF",
    name: "Ceftriaxone powder for injection",
    substance: "ceftriaxone",
    strength: "1 g",
    form: "powder for injection",
    unit: "vial",
    tier: 1,
    storage: "ambient",
    dhDaily: 25,
    unitCost: 0.7,
    shelfLifeDays: 720,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "DZP",
    name: "Diazepam injection",
    substance: "diazepam",
    strength: "5 mg/mL, 2 mL",
    form: "injection",
    unit: "ampoule",
    tier: 1,
    storage: "ambient",
    dhDaily: 6,
    unitCost: 0.5,
    shelfLifeDays: 720,
    carriedBy: UP_TO_SDH,
  },
  {
    code: "HCT",
    name: "Hydrocortisone powder for injection",
    substance: "hydrocortisone",
    strength: "100 mg",
    form: "powder for injection",
    unit: "vial",
    tier: 1,
    storage: "ambient",
    dhDaily: 8,
    unitCost: 0.8,
    shelfLifeDays: 720,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "ACT",
    name: "Artemether-lumefantrine dispersible tablet",
    substance: "artemether-lumefantrine",
    strength: "20 mg/120 mg",
    form: "dispersible tablet",
    unit: "tablet",
    tier: 1,
    storage: "ambient",
    dhDaily: 60,
    unitCost: 0.12,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "AMXC",
    name: "Amoxicillin capsule",
    substance: "amoxicillin",
    strength: "500 mg",
    form: "capsule",
    unit: "capsule",
    tier: 2,
    storage: "ambient",
    dhDaily: 180,
    unitCost: 0.05,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "AMXS",
    name: "Amoxicillin oral suspension",
    substance: "amoxicillin",
    strength: "125 mg/5 mL, 100 mL",
    form: "oral suspension",
    unit: "bottle",
    tier: 2,
    storage: "ambient",
    dhDaily: 20,
    unitCost: 0.65,
    shelfLifeDays: 540,
    carriedBy: UP_TO_CHC.concat("primary_health_centre"),
  },
  {
    code: "ORS",
    name: "Oral rehydration salts",
    substance: "oral rehydration salts",
    strength: "20.5 g sachet",
    form: "powder for solution",
    unit: "sachet",
    tier: 2,
    storage: "ambient",
    dhDaily: 90,
    unitCost: 0.08,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "ZNC",
    name: "Zinc sulfate dispersible tablet",
    substance: "zinc sulfate",
    strength: "20 mg",
    form: "dispersible tablet",
    unit: "tablet",
    tier: 2,
    storage: "ambient",
    dhDaily: 70,
    unitCost: 0.03,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "MET",
    name: "Metformin tablet",
    substance: "metformin",
    strength: "500 mg",
    form: "tablet",
    unit: "tablet",
    tier: 2,
    storage: "ambient",
    dhDaily: 260,
    unitCost: 0.02,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "AML",
    name: "Amlodipine tablet",
    substance: "amlodipine",
    strength: "5 mg",
    form: "tablet",
    unit: "tablet",
    tier: 2,
    storage: "ambient",
    dhDaily: 220,
    unitCost: 0.02,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "ENA",
    name: "Enalapril tablet",
    substance: "enalapril",
    strength: "5 mg",
    form: "tablet",
    unit: "tablet",
    tier: 2,
    storage: "ambient",
    dhDaily: 150,
    unitCost: 0.03,
    shelfLifeDays: 720,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "GEN",
    name: "Gentamicin injection",
    substance: "gentamicin",
    strength: "80 mg/2 mL",
    form: "injection",
    unit: "ampoule",
    tier: 2,
    storage: "ambient",
    dhDaily: 40,
    unitCost: 0.25,
    shelfLifeDays: 720,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "PCM",
    name: "Paracetamol tablet",
    substance: "paracetamol",
    strength: "500 mg",
    form: "tablet",
    unit: "tablet",
    tier: 3,
    storage: "ambient",
    dhDaily: 500,
    unitCost: 0.01,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "FEF",
    name: "Ferrous salt and folic acid tablet",
    substance: "ferrous salt + folic acid",
    strength: "60 mg/0.5 mg",
    form: "tablet",
    unit: "tablet",
    tier: 3,
    storage: "ambient",
    dhDaily: 300,
    unitCost: 0.01,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
  {
    code: "ATV",
    name: "Atorvastatin tablet",
    substance: "atorvastatin",
    strength: "20 mg",
    form: "tablet",
    unit: "tablet",
    tier: 3,
    storage: "ambient",
    dhDaily: 120,
    unitCost: 0.04,
    shelfLifeDays: 720,
    carriedBy: UP_TO_CHC,
  },
  {
    code: "OMP",
    name: "Omeprazole capsule",
    substance: "omeprazole",
    strength: "20 mg",
    form: "capsule",
    unit: "capsule",
    tier: 3,
    storage: "ambient",
    dhDaily: 160,
    unitCost: 0.03,
    shelfLifeDays: 720,
    carriedBy: ALL,
  },
];

export interface SupplierSpec {
  code: string;
  name: string;
}

export const SUPPLIERS: SupplierSpec[] = [
  { code: "SIM-SUP-A", name: "Meridian Pharma Distribution" },
  { code: "SIM-SUP-B", name: "Consolidated Medical Stores" },
  { code: "SIM-SUP-C", name: "Cold Chain Biologicals Ltd" },
];

/** Typical lead time by supplier, adjusted per medicine in the generator. */
export const SUPPLIER_LEAD_DAYS: Record<string, number> = {
  "SIM-SUP-A": 6,
  "SIM-SUP-B": 12,
  "SIM-SUP-C": 10,
};
