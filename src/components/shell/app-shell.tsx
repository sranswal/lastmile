import { NavLinks } from "./nav-links";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[17rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to main content
      </a>
      <aside className="no-print bg-forest-900 text-white md:sticky md:top-0 md:h-dvh">
        <div className="flex items-center gap-2 px-4 py-4 md:flex-col md:items-start md:gap-0 md:px-5 md:py-6">
          <span className="font-display text-xl font-extrabold tracking-wide">
            LAST<span className="text-mint-500">MILE</span>
          </span>
          <span className="hidden text-xs text-forest-100/80 md:block">
            Predictive Medicine Security Network
          </span>
        </div>
        <nav aria-label="Primary" className="px-2 pb-3 md:px-3">
          <NavLinks orientation="vertical" />
        </nav>
      </aside>
      <div className="min-w-0">
        <main id="main" className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
