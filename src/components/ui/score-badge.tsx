import type { Band, SecurityScore } from "@/domain/score";
import { StatusBadge, type Severity } from "./status-badge";

const BAND: Record<Band, { tone: Severity; label: string }> = {
  secure: { tone: "healthy", label: "Secure" },
  watch: { tone: "info", label: "Watch" },
  at_risk: { tone: "warning", label: "At risk" },
  critical: { tone: "critical", label: "Critical" },
};

/** Numeric score, displayed band, and status shown together so an override is never hidden. */
export function ScoreBadge({ score }: { score: SecurityScore }) {
  if (score.status === "unavailable" || score.score === null || !score.displayedBand) {
    return <StatusBadge severity="inactive">Not enough evidence</StatusBadge>;
  }
  const b = BAND[score.displayedBand];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="tabular font-display text-base font-bold text-forest-900">
        {score.score}
      </span>
      <StatusBadge severity={b.tone}>
        {b.label}
        {score.displayedBand !== score.numericBand ? " (capped)" : ""}
      </StatusBadge>
      {score.status === "provisional" ? (
        <span className="text-xs text-slate-600">provisional</span>
      ) : null}
    </span>
  );
}

export const BAND_LABEL: Record<Band, string> = {
  secure: "Secure",
  watch: "Watch",
  at_risk: "At risk",
  critical: "Critical",
};
