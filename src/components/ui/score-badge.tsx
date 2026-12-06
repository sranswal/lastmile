import type { Band, SecurityScore } from "@/domain/score";
import { StatusBadge, type Severity } from "./status-badge";

const BAND: Record<Band, { tone: Severity; label: string }> = {
  secure: { tone: "healthy", label: "Secure" },
  watch: { tone: "info", label: "Watch" },
  at_risk: { tone: "warning", label: "At risk" },
  critical: { tone: "critical", label: "Critical" },
};

/**
 * Raw composite score, operational band, coverage, and any critical override shown together, so a
 * high number never hides a critical medicine. When the band is capped, the reason and the
 * affected medicines are stated next to the number.
 */
export function ScoreBadge({ score }: { score: SecurityScore }) {
  if (score.status === "unavailable" || score.score === null || !score.displayedBand) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <StatusBadge severity="inactive">Not enough evidence</StatusBadge>
        <span className="text-xs text-slate-600">coverage {Math.round(score.coverage * 100)}%</span>
      </span>
    );
  }
  const b = BAND[score.displayedBand];
  const capped = score.numericBand !== null && score.displayedBand !== score.numericBand;
  const medicines = [...new Set(score.criticalAlerts.map((a) => a.medicine))];
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="tabular font-display text-base font-bold text-forest-900">
          {score.score}
          <span className="text-xs font-normal text-slate-600">/100</span>
        </span>
        <StatusBadge severity={b.tone}>
          {capped ? "Band: " : ""}
          {b.label}
        </StatusBadge>
        {score.status === "provisional" ? (
          <span className="text-xs text-slate-600">provisional</span>
        ) : null}
      </span>
      {capped ? (
        <span className="text-xs text-critical">
          Score alone: {BAND[score.numericBand!].label}. Capped by a critical shortage of{" "}
          {medicines.slice(0, 2).join(", ")}
          {medicines.length > 2 ? ` and ${medicines.length - 2} more` : ""}.
        </span>
      ) : null}
      <span className="text-xs text-slate-600">coverage {Math.round(score.coverage * 100)}%</span>
    </span>
  );
}
export const BAND_LABEL: Record<Band, string> = {
  secure: "Secure",
  watch: "Watch",
  at_risk: "At risk",
  critical: "Critical",
};
