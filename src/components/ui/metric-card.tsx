import { cn } from "@/lib/cn";

/** A labelled figure. Must be rendered inside a <dl>. */
export function MetricCard({
  label,
  value,
  hint,
  className,
  size = "lg",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  size?: "md" | "lg";
}) {
  return (
    <div className={cn("rounded-panel border border-line bg-surface p-4", className)}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</dt>
      <dd className="mt-1">
        <span
          className={cn(
            "font-display font-bold tabular text-forest-900",
            size === "lg" ? "text-3xl" : "text-xl",
          )}
        >
          {value}
        </span>
        {hint ? <span className="mt-1 block text-xs text-slate-600">{hint}</span> : null}
      </dd>
    </div>
  );
}
