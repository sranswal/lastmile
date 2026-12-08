import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand/brand-mark";
import { HeroNetwork } from "@/components/landing/hero-network";

/**
 * Entry layout for sign-in, invitations, and access messages: the brand and one line on the left,
 * the task on the right, and a way back to the public site. The product story lives on the landing
 * page, not here.
 */
export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <main
      id="main"
      className="flex min-h-dvh flex-col bg-ivory lg:grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]"
    >
      <section
        aria-label="LASTMILE"
        className="relative hidden overflow-hidden bg-forest-900 px-12 py-10 text-white lg:flex lg:flex-col"
      >
        <Link
          href="/"
          className="flex w-fit items-center gap-2 font-display text-xl font-extrabold tracking-wide"
        >
          <BrandMark variant="dark" size={34} />
          <span>
            LAST<span className="text-mint-500">MILE</span>
          </span>
        </Link>
        <div className="my-auto max-w-md">
          <HeroNetwork className="w-full" />
          <p className="mt-6 font-display text-3xl font-bold">Medicine without gaps.</p>
          <p className="mt-2 text-forest-100">Predictive Medicine Security Network</p>
        </div>
        <p className="flex max-w-md items-start gap-2 text-sm text-forest-100">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-mint-500" />
          Signing in proves who you are. An administrator decides what you can see.
        </p>
      </section>
      <div className="flex flex-1 flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 font-display text-lg font-extrabold text-forest-900 lg:invisible">
            <BrandMark variant="tile" size={30} />
            <span>
              LAST<span className="text-mint-700">MILE</span>
            </span>
          </p>
          <Link
            href="/"
            className="flex items-center gap-1.5 text-sm font-semibold text-forest-800 hover:underline"
          >
            <ArrowLeft aria-hidden className="size-4" />
            Back to home
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center py-8">
          <section className="w-full max-w-sm" aria-labelledby="auth-title">
            <h1 id="auth-title" className="font-display text-2xl font-bold text-forest-900">
              {title}
            </h1>
            {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
            <div className="mt-6">{children}</div>
          </section>
        </div>
      </div>
    </main>
  );
}
