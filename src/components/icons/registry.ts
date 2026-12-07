import {
  Activity,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Boxes,
  Building2,
  CalendarClock,
  ClipboardList,
  Compass,
  Database,
  Factory,
  FlaskConical,
  Hospital,
  Hourglass,
  House,
  HousePlus,
  MessageSquareText,
  Network,
  Package,
  PackagePlus,
  RouteOff,
  Scale,
  Settings2,
  ShieldCheck,
  Snowflake,
  TrendingDown,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

/*
 * One place for every icon meaning in LASTMILE, all from Lucide at its default 2px stroke.
 * Icons support text, they never replace it: every status, risk, and facility type is also shown
 * in words, and decorative icons are hidden from assistive technology (aria-hidden).
 */

export type ModuleKey =
  | "pulse"
  | "foresight"
  | "rescue"
  | "lifeline"
  | "source"
  | "network"
  | "score"
  | "sandbox"
  | "ask"
  | "briefing"
  | "data"
  | "admin"
  | "members"
  | "policy"
  | "exploration";

export const MODULE_ICONS: Record<ModuleKey, { icon: LucideIcon; meaning: string }> = {
  pulse: { icon: Activity, meaning: "Network command center" },
  foresight: { icon: TrendingDown, meaning: "Stockout forecasts" },
  rescue: { icon: Hourglass, meaning: "Expiry intelligence" },
  lifeline: { icon: ArrowRightLeft, meaning: "Redistribution between facilities" },
  source: { icon: PackagePlus, meaning: "Procurement" },
  network: { icon: Network, meaning: "Supply network map" },
  score: { icon: ShieldCheck, meaning: "Medicine Security Score" },
  sandbox: { icon: FlaskConical, meaning: "Scenario simulation" },
  ask: { icon: MessageSquareText, meaning: "Decision assistant" },
  briefing: { icon: ClipboardList, meaning: "What needs attention" },
  data: { icon: Database, meaning: "Data quality, import, and export" },
  admin: { icon: Settings2, meaning: "Network setup and records" },
  members: { icon: Users, meaning: "Access and invitations" },
  policy: { icon: Scale, meaning: "Operational policy" },
  exploration: { icon: Compass, meaning: "Simulated exploration network" },
};

export type FacilityType =
  | "regional_warehouse"
  | "district_hospital"
  | "sub_district_hospital"
  | "community_health_centre"
  | "primary_health_centre";

/** Facility types, from the largest store to the smallest point of care. */
export const FACILITY_ICONS: Record<FacilityType, { icon: LucideIcon; label: string }> = {
  regional_warehouse: { icon: Warehouse, label: "District warehouse" },
  district_hospital: { icon: Hospital, label: "District hospital" },
  sub_district_hospital: { icon: Building2, label: "Sub-district hospital" },
  community_health_centre: { icon: HousePlus, label: "Community health centre" },
  primary_health_centre: { icon: House, label: "Primary health centre" },
};

export const facilityIcon = (type: string) =>
  FACILITY_ICONS[type as FacilityType] ?? { icon: Building2, label: type.replace(/_/g, " ") };

export type SupplyKey =
  | "supplier"
  | "batch"
  | "stock"
  | "transport"
  | "coldChain"
  | "incoming"
  | "outgoing"
  | "routeDisrupted"
  | "expiryRisk";

export const SUPPLY_ICONS: Record<SupplyKey, { icon: LucideIcon; label: string }> = {
  supplier: { icon: Factory, label: "Supplier" },
  batch: { icon: Package, label: "Medicine batch" },
  stock: { icon: Boxes, label: "Stock on hand" },
  transport: { icon: Truck, label: "Transport" },
  coldChain: { icon: Snowflake, label: "Cold chain" },
  incoming: { icon: ArrowDownToLine, label: "Incoming stock" },
  outgoing: { icon: ArrowUpFromLine, label: "Outgoing stock" },
  routeDisrupted: { icon: RouteOff, label: "Route disrupted" },
  expiryRisk: { icon: CalendarClock, label: "Expiry risk" },
};
