import { cn } from "@/lib/cn";

export type DataState = "confirmed" | "forecast" | "simulated" | "stale";

const LABEL: Record<DataState, string> = {
  confirmed: "Confirmed",
  forecast: "Forecast",
  simulated: "Simulated",
  stale: "Stale",
};

const STYLE: Record<DataState, string> = {
  confirmed: "border-forest-700 text-forest-800 bg-surface",
  forecast: "border-info text-info border-dashed bg-info-bg",
  simulated: "border-warning text-warning bg-warning-bg",
  stale: "border-inactive text-inactive bg-inactive-bg line-through decoration-transparent",
};

/**
 * Marks the provenance of a value. Distinguishes by border style and text,
 * so the distinction survives grayscale and color-blind viewing.
 */
export function DataStateTag({ state, className }: { state: DataState; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-control border px-1.5 py-px font-mono text-[11px] uppercase tracking-wide",
        STYLE[state],
        className,
      )}
    >
      {LABEL[state]}
    </span>
  );
}
