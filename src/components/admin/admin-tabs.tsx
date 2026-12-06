"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/admin", label: "Setup and readiness" },
  { href: "/admin/facilities", label: "Facilities" },
  { href: "/admin/medicines", label: "Medicines" },
  { href: "/admin/suppliers", label: "Suppliers" },
  { href: "/admin/routes", label: "Routes" },
  { href: "/admin/inventory", label: "Inventory" },
  { href: "/admin/policy", label: "Policy" },
];

export function AdminTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Administration" className="mb-5 overflow-x-auto border-b border-line">
      <ul className="flex min-w-max gap-1">
        {TABS.map((t) => {
          const active = t.href === "/admin" ? pathname === "/admin" : pathname.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-block border-b-2 px-3 py-2 text-sm",
                  active
                    ? "border-forest-900 font-semibold text-forest-900"
                    : "border-transparent text-slate-600 hover:text-forest-900",
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
