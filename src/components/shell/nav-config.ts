import { LayoutDashboard, Route, ShoppingCart, TrendingDown, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  /** Branded module name. */
  module: string;
  /** Plain description so users need not learn the branded term. */
  label: string;
  icon: LucideIcon;
};

/** Only routes that exist are listed. Add an entry when its page ships. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", module: "Pulse", label: "Network command center", icon: LayoutDashboard },
  { href: "/foresight", module: "Foresight", label: "Stockout forecasts", icon: TrendingDown },
  { href: "/lifeline", module: "Lifeline", label: "Redistribution", icon: Route },
  { href: "/source", module: "Source", label: "Procurement", icon: ShoppingCart },
];
