import {
  CalendarClock,
  ClipboardList,
  Database,
  FlaskConical,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Route,
  ShoppingCart,
  TrendingDown,
  Users,
  type LucideIcon,
} from "lucide-react";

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
  { href: "/briefing", module: "Briefing", label: "What needs attention", icon: ClipboardList },
  { href: "/network", module: "Network", label: "Supply network map", icon: Network },
  { href: "/foresight", module: "Foresight", label: "Stockout forecasts", icon: TrendingDown },
  { href: "/rescue", module: "Rescue", label: "Expiry intelligence", icon: CalendarClock },
  { href: "/lifeline", module: "Lifeline", label: "Redistribution", icon: Route },
  { href: "/source", module: "Source", label: "Procurement", icon: ShoppingCart },
  { href: "/ask", module: "Ask Lastmile", label: "Decision assistant", icon: MessageSquareText },
  { href: "/sandbox", module: "Sandbox", label: "Scenario simulation", icon: FlaskConical },
  { href: "/data", module: "Data", label: "Quality, import, export", icon: Database },
  { href: "/members", module: "Members", label: "Access and invitations", icon: Users },
];
