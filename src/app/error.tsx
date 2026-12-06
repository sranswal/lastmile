"use client";

/**
 * Shown when a page or the app shell fails to render, for example while the database is
 * unreachable. Placed at the root so it also catches errors in the signed-in layout. No error
 * details are shown; they stay in the server log.
 */
export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory p-6">
      <section
        className="max-w-md rounded-panel border border-line bg-surface p-6 text-sm"
        role="alert"
      >
        <p className="font-display text-xl font-extrabold tracking-wide text-forest-900">
          LAST<span className="text-mint-700">MILE</span>
        </p>
        <h1 className="mt-3 text-lg font-semibold">This page could not be loaded</h1>
        <p className="mt-2 text-slate-600">
          LASTMILE could not reach the data it needs. No change was made. Try again in a moment; if
          the problem continues, contact your administrator.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 rounded-control bg-forest-900 px-3 py-1.5 font-semibold text-white hover:bg-forest-800"
        >
          Try again
        </button>
      </section>
    </main>
  );
}
