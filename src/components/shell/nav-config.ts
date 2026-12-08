import type { LucideIcon } from "lucide-react";
import { MODULE_ICONS } from "@/components/icons/registry";

export type NavItem = {
  href: string;
  /** Branded module name. */
  module: string;
  /** Plain description so users need not learn the branded term. */
  label: string;
  icon: LucideIcon;
};

export type NavGroup = { heading: string; items: NavItem[] };

/** Only routes that exist are listed. Add an entry when its page ships. */
export const NAV_GROUPS: NavGroup[] = [
  {
    heading: "Monitor and act",
    items: [
      {
        href: "/pulse",
        module: "Pulse",
        label: "Network command center",
        icon: MODULE_ICONS.pulse.icon,
      },
      {
        href: "/briefing",
        module: "Briefing",
        label: "What needs attention",
        icon: MODULE_ICONS.briefing.icon,
      },
      {
        href: "/network",
        module: "Network",
        label: "Supply network map",
        icon: MODULE_ICONS.network.icon,
      },
      {
        href: "/foresight",
        module: "Foresight",
        label: "Stockout forecasts",
        icon: MODULE_ICONS.foresight.icon,
      },
      {
        href: "/rescue",
        module: "Rescue",
        label: "Expiry intelligence",
        icon: MODULE_ICONS.rescue.icon,
      },
      {
        href: "/lifeline",
        module: "Lifeline",
        label: "Redistribution",
        icon: MODULE_ICONS.lifeline.icon,
      },
      { href: "/source", module: "Source", label: "Procurement", icon: MODULE_ICONS.source.icon },
    ],
  },
  {
    heading: "Analyse",
    items: [
      {
        href: "/tour",
        module: "Guided tour",
        label: "One shortage, start to finish",
        icon: MODULE_ICONS.exploration.icon,
      },
      {
        href: "/ask",
        module: "Ask Lastmile",
        label: "Decision assistant",
        icon: MODULE_ICONS.ask.icon,
      },
      {
        href: "/sandbox",
        module: "Sandbox",
        label: "Scenario simulation",
        icon: MODULE_ICONS.sandbox.icon,
      },
    ],
  },
  {
    heading: "Manage",
    items: [
      {
        href: "/admin",
        module: "Admin",
        label: "Network setup and records",
        icon: MODULE_ICONS.admin.icon,
      },
      {
        href: "/data",
        module: "Data",
        label: "Quality, import, export",
        icon: MODULE_ICONS.data.icon,
      },
      {
        href: "/members",
        module: "Members",
        label: "Access and invitations",
        icon: MODULE_ICONS.members.icon,
      },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
