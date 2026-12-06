"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV_GROUPS } from "./nav-config";

export function NavLinks({
  compact = false,
  guest = false,
}: {
  compact?: boolean;
  guest?: boolean;
}) {
  const pathname = usePathname();
  return (
    <div className="space-y-3">
      {NAV_GROUPS.filter((g) => !(guest && g.heading === "Manage")).map((group) => (
        <div key={group.heading}>
          <p className="px-3 pb-1 text-[0.68rem] font-semibold uppercase tracking-wider text-forest-100/70">
            {group.heading}
          </p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map(({ href, module, label, icon: Icon }) => {
              const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-control px-3 text-sm",
                      compact ? "py-2.5" : "py-1.5",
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
        </div>
      ))}
    </div>
  );
}
