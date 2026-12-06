export function AuthFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center bg-ivory px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center font-display text-2xl font-extrabold tracking-wide text-forest-900">
          LAST<span className="text-mint-700">MILE</span>
          <span className="mt-1 block text-xs font-medium tracking-normal text-slate-600">
            Predictive Medicine Security Network
          </span>
        </p>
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
    </main>
  );
}
