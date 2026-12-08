import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import {
  BadgeCheck,
  CalendarClock,
  ClipboardCheck,
  EyeOff,
  FileSearch,
  Layers,
  LineChart,
  ShieldCheck,
  Siren,
  UserCheck,
} from "lucide-react";
import { BrandMark } from "@/components/brand/brand-mark";
import { MODULE_ICONS, type ModuleKey } from "@/components/icons/registry";
import { ExploreDemoButton } from "@/components/landing/explore-demo";
import { HeroNetwork } from "@/components/landing/hero-network";
import { DOCS_URL, docUrl, LandingNav, REPO_URL } from "@/components/landing/landing-nav";

/*
 * The public product page. Static: it reads no session and no workspace data, so nothing private
 * can be cached into it. Every statement describes implemented behaviour; the only figures are the
 * synthetic demonstration dataset's own size, labelled as such.
 */

export const metadata: Metadata = {
  title: { absolute: "LASTMILE: Medicine without gaps" },
  alternates: { canonical: "/" },
};

const PROBLEMS = [
  {
    Icon: EyeOff,
    title: "Fragmented visibility",
    text: "Each facility sees only its own shelf, so nobody sees the shortage forming across the district.",
  },
  {
    Icon: CalendarClock,
    title: "Reactive ordering",
    text: "Orders start once stock is already low, when supplier lead time is longer than the time left.",
  },
  {
    Icon: Siren,
    title: "Expiry beside shortage",
    text: "Surplus expires unused in one facility while a nearby one runs out of the same medicine.",
  },
];

const LOOP: { module: ModuleKey; step: string; text: string }[] = [
  { module: "pulse", step: "Detect", text: "Every facility and medicine, assessed together" },
  { module: "foresight", step: "Forecast", text: "Expected and pessimistic stockout dates" },
  { module: "lifeline", step: "Redistribute", text: "Safe surplus moved before the gap opens" },
  { module: "rescue", step: "Rescue", text: "Expiring batches sent where they are used" },
  { module: "source", step: "Procure", text: "Orders only for what transfers cannot cover" },
  { module: "score", step: "Approve", text: "People decide; every step is audited" },
];

const CAPABILITIES: { module: ModuleKey; name: string; text: string }[] = [
  {
    module: "foresight",
    name: "Foresight",
    text: "Per-facility demand forecasts, with the method chosen by back-testing and the uncertainty stated.",
  },
  {
    module: "lifeline",
    name: "Lifeline",
    text: "Network-wide transfer plans that keep every donor above its own safety stock.",
  },
  {
    module: "rescue",
    name: "Rescue",
    text: "Finds batches that will expire unused and the facilities that can use them in time.",
  },
  {
    module: "source",
    name: "Source",
    text: "Sizes orders for the remaining need and flags when normal lead time is too slow.",
  },
  {
    module: "network",
    name: "Network",
    text: "A live map of facilities, routes, closures, and medicine in motion.",
  },
  {
    module: "score",
    name: "Medicine Security Score",
    text: "One explainable score per facility across coverage, expiry, and supply reliability.",
  },
  {
    module: "sandbox",
    name: "Sandbox",
    text: "Plays outbreaks, road closures, and supplier delays through the same engines.",
  },
  {
    module: "ask",
    name: "Ask Lastmile",
    text: "Answers questions from LASTMILE's own figures, with links to the evidence.",
  },
];

const SHOWCASE = [
  {
    image: "/screenshots/pulse.png",
    alt: "Pulse command centre showing priority shortages, metric cards, and the intervention queue for the synthetic Aaranya network",
    eyebrow: "Pulse",
    title: "See risk before it reaches a patient",
    points: [
      "One queue, ordered by risk, medicine criticality, and time to stockout",
      "Life-saving medicines raised separately, never averaged away",
      "The deadline by which each intervention must start",
    ],
  },
  {
    image: "/screenshots/foresight.png",
    alt: "Foresight detail for one medicine at one facility: projected inventory chart with expected and pessimistic lines, and stockout and deadline figures",
    eyebrow: "Foresight",
    title: "Understand every forecast",
    points: [
      "Expected and pessimistic stockout, shown on one projection",
      "Which supply was counted, and which was not, and why",
      "The method and its back-tested error, one click away",
    ],
  },
  {
    image: "/screenshots/lifeline.png",
    alt: "Lifeline plan showing two proposed transfers from donor facilities to the facility at risk, with arrival times and the combined outcome",
    eyebrow: "Lifeline",
    title: "Act on one coordinated plan",
    points: [
      "Each donor, quantity, and arrival time, with what it contributes",
      "Rejected donors listed with the reason",
      "Approval re-checks the plan and reserves stock in one step",
    ],
  },
];

const TRUST = [
  {
    Icon: UserCheck,
    title: "People decide",
    text: "LASTMILE recommends; authorized staff approve every transfer and order. Nobody approves their own request.",
  },
  {
    Icon: FileSearch,
    title: "Every figure is traceable",
    text: "Recommendations show their constraint checks, rejected alternatives, and the records behind them.",
  },
  {
    Icon: LineChart,
    title: "Honest results",
    text: "Benchmarks are published as measured, including where a simpler method does as well or better.",
  },
  {
    Icon: Layers,
    title: "Separate workspaces",
    text: "Operational records and synthetic exploration data are isolated by the database itself.",
  },
  {
    Icon: ShieldCheck,
    title: "Supply data only",
    text: "No patient information is collected. LASTMILE is decision support, not clinical software.",
  },
  {
    Icon: BadgeCheck,
    title: "Clear about the assistant",
    text: "On this deployment Ask Lastmile answers with a deterministic, labelled summary; generative AI is not enabled.",
  },
];

const DATASET = [
  { value: "12", label: "facilities, warehouse to primary care" },
  { value: "35", label: "essential medicines from NLEM 2022" },
  { value: "180", label: "days of generated consumption history" },
  { value: "6", label: "fictional suppliers with lead times" },
];

export default function LandingPage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to main content
      </a>
      <LandingNav />
      <main id="main">
        {/* Hero */}
        <section
          aria-labelledby="hero-title"
          className="relative overflow-hidden bg-forest-900 text-white"
        >
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-12 md:px-8 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-20">
            <div className="lm-rise">
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-mint-500">
                Predictive Medicine Security Network
              </p>
              <h1
                id="hero-title"
                className="mt-4 font-display text-5xl font-extrabold leading-[1.05] tracking-tight md:text-6xl"
              >
                Medicine
                <br />
                without gaps.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-forest-100">
                LASTMILE predicts which facility will run out of which essential medicine, finds
                safe stock elsewhere in the network, and plans what to order, so district teams act
                days before a shelf goes empty.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <ExploreDemoButton />
                <Link
                  href="/sign-in"
                  className="rounded-control border border-white/30 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:border-white hover:bg-white/5"
                >
                  Sign in
                </Link>
              </div>
              <p className="mt-4 text-sm text-forest-100/80">
                Read-only demo on a synthetic district network. No account needed.
              </p>
            </div>
            <div className="relative">
              <HeroNetwork className="w-full" />
              <ul className="pointer-events-none absolute inset-0 hidden text-xs font-semibold sm:block">
                <HeroChip className="left-[2%] top-[6%]" dot="bg-mint-500">
                  District warehouse
                </HeroChip>
                <HeroChip className="bottom-0 right-[12%]" dot="bg-[#F5B547]">
                  Stockout predicted
                </HeroChip>
                <HeroChip className="bottom-0 left-[2%]" dot="bg-mint-500">
                  Transfer proposed, awaiting approval
                </HeroChip>
              </ul>
            </div>
          </div>
        </section>

        {/* Problem */}
        <section id="problem" aria-labelledby="problem-title" className="scroll-mt-16 bg-ivory">
          <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
            <div className="lm-reveal max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-healthy">
                The last-mile problem
              </p>
              <h2
                id="problem-title"
                className="mt-3 font-display text-3xl font-bold text-forest-900 md:text-4xl"
              >
                Shortages happen where the medicine already exists.
              </h2>
              <p className="mt-4 text-lg text-slate-600">
                A primary health centre runs out while a hospital nearby holds more than it can use
                before expiry. What is missing is foresight and coordination.
              </p>
            </div>
            <ul className="mt-12 grid gap-5 md:grid-cols-3">
              {PROBLEMS.map(({ Icon, title, text }) => (
                <li
                  key={title}
                  className="lm-reveal rounded-panel border border-line bg-surface p-6 transition-shadow hover:shadow-md"
                >
                  <span className="inline-flex size-11 items-center justify-center rounded-full bg-critical-bg text-critical">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <h3 className="mt-4 font-display text-lg font-semibold text-forest-900">
                    {title}
                  </h3>
                  <p className="mt-2 text-slate-600">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Approach */}
        <section id="approach" aria-labelledby="approach-title" className="scroll-mt-16 bg-surface">
          <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
            <div className="lm-reveal max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-healthy">
                The LASTMILE approach
              </p>
              <h2
                id="approach-title"
                className="mt-3 font-display text-3xl font-bold text-forest-900 md:text-4xl"
              >
                One connected decision loop for the whole network.
              </h2>
            </div>
            <ol className="relative mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <span
                aria-hidden
                className="absolute left-0 right-0 top-7 hidden h-0.5 bg-gradient-to-r from-mint-500/0 via-mint-500 to-mint-500/0 lg:block"
              />
              {LOOP.map(({ module, step, text }, i) => {
                const Icon = MODULE_ICONS[module].icon;
                return (
                  <li key={step} className="lm-reveal relative">
                    <span className="relative z-10 flex size-14 items-center justify-center rounded-full border-4 border-surface bg-forest-900 text-mint-500">
                      <Icon aria-hidden className="size-6" />
                    </span>
                    <p className="mt-4 text-xs font-semibold text-slate-600">Step {i + 1}</p>
                    <h3 className="font-display text-lg font-bold text-forest-900">{step}</h3>
                    <p className="mt-1 text-sm text-slate-600">{text}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Product in use */}
        <section aria-labelledby="how-title" className="bg-ivory">
          <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
            <div className="lm-reveal max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-healthy">
                How it works
              </p>
              <h2
                id="how-title"
                className="mt-3 font-display text-3xl font-bold text-forest-900 md:text-4xl"
              >
                From a forming shortage to an approved plan.
              </h2>
            </div>
            <div className="mt-14 space-y-20">
              {SHOWCASE.map((s, i) => (
                <article
                  key={s.eyebrow}
                  className="lm-reveal grid items-center gap-8 lg:grid-cols-[1fr_1.35fr]"
                >
                  <div className={i % 2 ? "lg:order-2" : undefined}>
                    <p className="text-sm font-semibold text-healthy">{s.eyebrow}</p>
                    <h3 className="mt-2 font-display text-2xl font-bold text-forest-900">
                      {s.title}
                    </h3>
                    <ul className="mt-5 space-y-3">
                      {s.points.map((p) => (
                        <li key={p} className="flex gap-3 text-slate-600">
                          <ClipboardCheck
                            aria-hidden
                            className="mt-0.5 size-5 shrink-0 text-healthy"
                          />
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <figure className="overflow-hidden rounded-panel border border-line bg-surface shadow-[0_24px_60px_-30px_rgba(9,45,43,0.45)]">
                    <div aria-hidden className="flex gap-1.5 border-b border-line px-4 py-2.5">
                      <span className="size-2.5 rounded-full bg-line" />
                      <span className="size-2.5 rounded-full bg-line" />
                      <span className="size-2.5 rounded-full bg-line" />
                    </div>
                    <Image
                      src={s.image}
                      alt={s.alt}
                      width={1440}
                      height={900}
                      sizes="(min-width: 1024px) 720px, 100vw"
                      className="h-auto w-full"
                    />
                    <figcaption className="sr-only">
                      Screenshot of {s.eyebrow} on the synthetic demonstration network.
                    </figcaption>
                  </figure>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section
          id="capabilities"
          aria-labelledby="capabilities-title"
          className="scroll-mt-16 bg-forest-900 text-white"
        >
          <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
            <div className="lm-reveal max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-mint-500">
                Capabilities
              </p>
              <h2
                id="capabilities-title"
                className="mt-3 font-display text-3xl font-bold md:text-4xl"
              >
                Intelligence for every supply decision.
              </h2>
            </div>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {CAPABILITIES.map(({ module, name, text }) => {
                const Icon = MODULE_ICONS[module].icon;
                return (
                  <li
                    key={name}
                    className="lm-reveal rounded-panel border border-white/10 bg-white/[0.03] p-5 transition-colors hover:border-mint-500/50 hover:bg-white/[0.06]"
                  >
                    <Icon aria-hidden className="size-6 text-mint-500" />
                    <h3 className="mt-4 font-display text-base font-semibold">{name}</h3>
                    <p className="mt-1.5 text-sm text-forest-100">{text}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Demo */}
        <section id="demo" aria-labelledby="demo-title" className="scroll-mt-16 bg-surface">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:px-8 lg:grid-cols-2 lg:items-center">
            <div className="lm-reveal">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-healthy">
                Try it now
              </p>
              <h2
                id="demo-title"
                className="mt-3 font-display text-3xl font-bold text-forest-900 md:text-4xl"
              >
                Explore Aaranya, a synthetic district.
              </h2>
              <p className="mt-4 text-lg text-slate-600">
                Its structure follows India&apos;s public health facility levels and the National
                List of Essential Medicines 2022. Every stock level, demand figure, and price is
                generated, and described as of its reference date, 8 December 2026.
              </p>
              <p className="mt-4 text-slate-600">
                The demo is read only: forecasts, plans, rescue, procurement, precomputed crisis
                scenarios, and a guided tour that follows one shortage from start to finish.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <ExploreDemoButton tone="forest" />
                <a
                  href={docUrl("dataset.md")}
                  className="text-sm font-semibold text-forest-800 underline underline-offset-4"
                >
                  How the dataset was built
                </a>
              </div>
            </div>
            <div className="lm-reveal">
              <dl className="grid grid-cols-2 gap-4">
                {DATASET.map((d) => (
                  <div key={d.label} className="rounded-panel border border-line bg-ivory p-6">
                    <dt className="sr-only">{d.label}</dt>
                    <dd>
                      <span className="block font-display text-4xl font-extrabold text-forest-900">
                        {d.value}
                      </span>
                      <span className="mt-1 block text-sm text-slate-600">{d.label}</span>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-slate-600">
                Size of the synthetic demonstration dataset (version aaranya-2026.1). Not real
                facilities, patients, or suppliers.
              </p>
            </div>
          </div>
        </section>

        {/* Trust */}
        <section aria-labelledby="trust-title" className="bg-ivory">
          <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
            <div className="lm-reveal max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-healthy">
                Trust and transparency
              </p>
              <h2
                id="trust-title"
                className="mt-3 font-display text-3xl font-bold text-forest-900 md:text-4xl"
              >
                Built to be checked, not taken on faith.
              </h2>
            </div>
            <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {TRUST.map(({ Icon, title, text }) => (
                <li key={title} className="lm-reveal flex gap-4">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-forest-900 text-mint-500">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <div>
                    <h3 className="font-display font-semibold text-forest-900">{title}</h3>
                    <p className="mt-1 text-sm text-slate-600">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Final call to action */}
        <section aria-labelledby="cta-title" className="bg-forest-900 text-white">
          <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 px-5 py-16 md:flex-row md:items-center md:justify-between md:px-8">
            <div>
              <h2 id="cta-title" className="font-display text-3xl font-bold">
                See a shortage prevented, start to finish.
              </h2>
              <p className="mt-2 text-forest-100">
                Five minutes in the demo, or sign in to your workspace.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ExploreDemoButton />
              <Link
                href="/sign-in"
                className="rounded-control border border-white/30 px-5 py-2.5 text-sm font-semibold transition-colors hover:border-white hover:bg-white/5"
              >
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-forest-950 text-forest-100">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:grid-cols-[1.4fr_1fr_1fr] md:px-8">
          <div>
            <p className="flex items-center gap-2 font-display text-lg font-extrabold text-white">
              <BrandMark variant="dark" size={28} />
              <span>
                LAST<span className="text-mint-500">MILE</span>
              </span>
            </p>
            <p className="mt-2 text-sm">
              Medicine without gaps. Predictive Medicine Security Network.
            </p>
            <p className="mt-4 max-w-sm text-xs text-forest-100/80">
              Supply-chain decision support. Not clinical software. The demonstration network is
              synthetic.
            </p>
          </div>
          <nav aria-label="Product">
            <h2 className="text-sm font-semibold text-white">Product</h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link href="/sign-in" className="hover:text-white">
                  Sign in
                </Link>
              </li>
              <li>
                <a href="#capabilities" className="hover:text-white">
                  Capabilities
                </a>
              </li>
              <li>
                <a href="#demo" className="hover:text-white">
                  Demo network
                </a>
              </li>
            </ul>
          </nav>
          <nav aria-label="Project">
            <h2 className="text-sm font-semibold text-white">Project</h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <a href={REPO_URL} className="hover:text-white">
                  GitHub repository
                </a>
              </li>
              <li>
                <a href={DOCS_URL} className="hover:text-white">
                  Documentation
                </a>
              </li>
              <li>
                <a href={docUrl("methodology.md")} className="hover:text-white">
                  Methodology and benchmarks
                </a>
              </li>
              <li>
                <a href={docUrl("security.md")} className="hover:text-white">
                  Security and access
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </footer>
    </>
  );
}

function HeroChip({
  children,
  className,
  dot,
}: {
  children: React.ReactNode;
  className: string;
  dot: string;
}) {
  return (
    <li
      className={`absolute flex items-center gap-2 rounded-full border border-white/15 bg-forest-900/90 px-3 py-1.5 text-white shadow-lg ${className}`}
    >
      <span aria-hidden className={`size-2 rounded-full ${dot}`} />
      {children}
    </li>
  );
}
