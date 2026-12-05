"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV_ITEMS } from "./nav-config";

export function NavLinks({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const pathname = usePathname();
  return (
    <ul className={cn("flex gap-1", orientation === "vertical" ? "flex-col" : "flex-row")}>
      {NAV_ITEMS.map(({ href, module, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-control px-3 py-2 text-sm",
                active
                  ? "bg-forest-800 text-white"
                  : "text-forest-100 hover:bg-forest-800/70 hover:text-white",
              )}
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className="flex flex-col leading-tight">
                <span className="font-semibold">{module}</span>
                <span className="text-xs text-forest-100/80">{label}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
