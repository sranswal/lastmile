"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/*
 * The guided tour's step bar. The tour is optional: it appears only after someone starts it, is
 * kept in this browser tab's session storage, and can be left at any time.
 */
const KEY = "lastmile:tour";

export interface TourState {
  steps: { module: string; title: string; href: string; finding: string }[];
  index: number;
}

export function readTour(): TourState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as TourState) : null;
  } catch {
    return null;
  }
}

export function writeTour(state: TourState | null) {
  if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
  else sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event("lastmile:tour"));
}

export function StartTourButton({ steps }: { steps: TourState["steps"] }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        writeTour({ steps, index: 0 });
        router.push(steps[0]!.href);
      }}
      className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800"
    >
      Start the guided tour
    </button>
  );
}

export function TourBar() {
  const router = useRouter();
  const pathname = usePathname();
  const [tour, setTour] = useState<TourState | null>(null);
  useEffect(() => {
    const sync = () => setTour(readTour());
    sync();
    window.addEventListener("lastmile:tour", sync);
    return () => window.removeEventListener("lastmile:tour", sync);
  }, [pathname]);
  if (!tour || pathname === "/tour") return null;
  const step = tour.steps[tour.index];
  if (!step) return null;
  const go = (index: number) => {
    const next = { ...tour, index };
    writeTour(next);
    router.push(tour.steps[index]!.href);
  };
  const last = tour.index === tour.steps.length - 1;
  return (
    <section
      aria-label="Guided tour"
      className="no-print sticky top-0 z-20 border-b border-mint-700/30 bg-forest-100 px-4 py-2 text-sm md:px-8"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          <span className="font-semibold text-forest-900">
            Guided tour, step {tour.index + 1} of {tour.steps.length}: {step.module}, {step.title}.
          </span>{" "}
          <span className="text-ink">{step.finding}</span>
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => go(tour.index - 1)}
            disabled={tour.index === 0}
            className="rounded-control border border-forest-900 bg-white px-3 py-1 font-semibold text-forest-900 disabled:opacity-40"
          >
            Previous
          </button>
          {last ? (
            <Link
              href="/tour"
              onClick={() => writeTour(null)}
              className="rounded-control bg-forest-900 px-3 py-1 font-semibold text-white"
            >
              Finish
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => go(tour.index + 1)}
              className="rounded-control bg-forest-900 px-3 py-1 font-semibold text-white"
            >
              Next
            </button>
          )}
          <button
            type="button"
            onClick={() => writeTour(null)}
            className="px-2 py-1 text-forest-800 underline"
          >
            Exit tour
          </button>
        </div>
      </div>
    </section>
  );
}
