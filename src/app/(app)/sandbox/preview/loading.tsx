/** Shown while an unsaved scenario preview is computed, which can take a minute on a small server. */
export default function PreviewLoading() {
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6 text-sm"
      role="status"
      aria-live="polite"
    >
      <h1 className="font-display text-lg font-semibold text-forest-900">Running scenario…</h1>
      <p className="mt-2 text-slate-600">
        The forecasting, redistribution, and procurement engines are running on a copy of the
        network, and every strategy is being played forward over its demand paths. This can take up
        to a minute.
      </p>
    </section>
  );
}
