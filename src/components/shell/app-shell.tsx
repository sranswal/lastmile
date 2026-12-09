import { BrandMark } from "@/components/brand/brand-mark";
import Link from "next/link";
import { TourBar } from "@/components/tour/tour-bar";
import { fmtDate } from "@/lib/format";
import { MobileNav } from "./mobile-nav";
import { NavLinks } from "./nav-links";
import { SignOutButton } from "./sign-out-button";
import { UserPanel, type ShellUser } from "./user-panel";

export function AppShell({ children, user }: { children: React.ReactNode; user: ShellUser }) {
  // Synthetic datasets describe a fixed day; say so, so dated figures are never mistaken for today.
  const asOf = user.referenceDate
    ? `, described as of its reference date ${fmtDate(user.referenceDate)} (not today)`
    : "";
  return (
    <div className="min-h-dvh overflow-x-clip md:grid md:grid-cols-[17rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to main content
      </a>
      <MobileNav
        guest={Boolean(user.guestUntil)}
        account={<UserPanel user={user} idSuffix="-mobile" />}
      />
      <aside className="dark-navigation no-print hidden flex-col bg-forest-900 text-white md:sticky md:top-0 md:flex md:h-dvh">
        <div className="flex flex-col px-5 py-5">
          <span className="flex items-center gap-2 font-display text-xl font-extrabold tracking-wide">
            <BrandMark variant="dark" size={28} />
            <span>
              LAST<span className="text-mint-500">MILE</span>
            </span>
          </span>
          <span className="text-xs text-forest-100/80">Predictive Medicine Security Network</span>
        </div>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 pb-3">
          <NavLinks guest={Boolean(user.guestUntil)} />
        </nav>
        <UserPanel user={user} />
      </aside>
      <div className="min-w-0">
        {user.guestUntil ? (
          <div className="no-print flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-warning/30 bg-warning-bg px-4 py-1.5 text-xs text-warning md:px-8">
            <p>
              <span className="font-semibold">Read-only demo</span> of a synthetic network{asOf}.
              Nothing you do is saved.
            </p>
            <Link href="/tour" className="font-semibold underline">
              Take the guided tour
            </Link>
            <SignOutButton
              label="Exit demo"
              to="/"
              className="mt-0 font-semibold text-warning hover:text-forest-900"
            />
          </div>
        ) : user.workspace !== "operational" ? (
          <p className="no-print border-b border-warning/30 bg-warning-bg px-4 py-1.5 text-center text-xs text-warning md:px-8">
            Exploration workspace: all facilities, stock, and history here are synthetic{asOf} and
            isolated from operational records.
          </p>
        ) : null}
        <TourBar />
        <main id="main" className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
