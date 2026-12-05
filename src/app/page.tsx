export default function PulsePage() {
  return (
    <>
      <header className="mb-6">
        <h1 className="font-display text-2xl font-bold text-forest-900">Pulse</h1>
        <p className="text-sm text-slate-600">Network command center</p>
      </header>
      <section
        aria-labelledby="no-data"
        className="rounded-panel border border-line bg-surface p-6"
      >
        <h2 id="no-data" className="font-display text-lg font-semibold text-forest-900">
          No network data connected
        </h2>
        <p className="mt-2 max-w-prose text-sm text-slate-600">
          Network metrics are calculated from inventory, consumption, and replenishment records.
          None are loaded in this environment yet, so no figures are shown.
        </p>
      </section>
    </>
  );
}
