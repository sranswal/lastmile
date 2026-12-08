import { NetworkHero } from "@/components/brand/illustrations";
import { BrandMark } from "@/components/brand/brand-mark";
import { CalendarClock, Route, ShieldCheck, TrendingDown } from "lucide-react";

const POINTS = [
  {
    Icon: TrendingDown,
    title: "See shortages before they happen",
    text: "Forecasts each facility's stock of every medicine from its own consumption, with the uncertainty stated.",
  },
  {
    Icon: Route,
    title: "Act while there is still time",
    text: "Finds stock elsewhere in the network that can arrive before a stockout, and orders for what transfers cannot cover.",
  },
  {
    Icon: CalendarClock,
    title: "Use stock before it expires",
    text: "Spots batches that will expire unused and matches them to facilities that can use them in time.",
  },
];

/**
 * Entry layout for sign-in, invitations, and access messages. Describes what the product does and
 * how access works, without claims the product cannot support.
 */
export function AuthFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main
      id="main"
      className="flex min-h-dvh flex-col bg-ivory lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
    >
      <section
        aria-label="About LASTMILE"
        className="order-2 bg-forest-900 px-6 py-8 text-white lg:order-1 lg:flex lg:flex-col lg:justify-center lg:px-14"
      >
        <p className="flex items-center gap-3 font-display text-3xl font-extrabold tracking-wide">
          <BrandMark variant="dark" size={44} />
          <span>
            LAST<span className="text-mint-500">MILE</span>
          </span>
        </p>
        <p className="mt-1 text-sm text-forest-100">Predictive Medicine Security Network</p>
        <p className="mt-4 font-display text-xl font-bold text-mint-400">Medicine without gaps.</p>
        <NetworkHero className="mt-5 hidden w-full max-w-md lg:block" />
        <p className="mt-4 max-w-lg text-lg font-semibold leading-snug">
          Medicine supply intelligence for health networks: keep essential medicines available at
          every facility, not just on average.
        </p>
        <ul className="mt-6 max-w-lg space-y-4">
          {POINTS.map(({ Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-mint-500" />
              <span>
                <span className="block font-semibold">{title}</span>
                <span className="text-sm text-forest-100">{text}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-6 flex max-w-lg gap-3 text-sm text-forest-100">
          <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mint-500" />
          <span>
            Every transfer and order is approved by people. LASTMILE recommends; it never moves
            stock on its own. It handles supply data only, never patient information.
          </span>
        </p>
      </section>
      <div className="order-1 flex items-center justify-center px-4 py-8 lg:order-2 lg:py-10">
        <div className="w-full max-w-sm">
          <div className="mb-5 lg:hidden">
            <p className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-wide text-forest-900">
              <BrandMark variant="tile" size={36} />
              <span>
                LAST<span className="text-mint-700">MILE</span>
              </span>
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Medicine without gaps. Predictive Medicine Security Network.
            </p>
          </div>
          <section
            className="rounded-panel border border-line bg-surface p-6"
            aria-labelledby="auth-title"
          >
            <h1 id="auth-title" className="mb-4 font-display text-lg font-bold text-forest-900">
              {title}
            </h1>
            {children}
          </section>
        </div>
      </div>
    </main>
  );
}
