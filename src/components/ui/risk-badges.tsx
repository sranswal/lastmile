import type { DeadlineState } from "@/domain/deadline";
import type { Severity as RiskSeverity } from "@/domain/assess";
import { StatusBadge, type Severity } from "./status-badge";

const RISK: Record<RiskSeverity, { tone: Severity; label: string }> = {
  critical: { tone: "critical", label: "Critical" },
  high: { tone: "critical", label: "High risk" },
  moderate: { tone: "warning", label: "Moderate risk" },
  low: { tone: "info", label: "Low risk" },
  none: { tone: "healthy", label: "No stockout projected" },
  unknown: { tone: "inactive", label: "Not assessed" },
};

export function RiskBadge({ severity }: { severity: RiskSeverity }) {
  const { tone, label } = RISK[severity];
  return <StatusBadge severity={tone}>{label}</StatusBadge>;
}

const DEADLINE: Record<DeadlineState, { tone: Severity; label: string }> = {
  window_missed: { tone: "critical", label: "Normal window missed" },
  immediate: { tone: "critical", label: "Immediate action" },
  action_soon: { tone: "warning", label: "Action required soon" },
  sufficient_window: { tone: "healthy", label: "Sufficient window" },
  unavailable: { tone: "inactive", label: "Deadline unavailable" },
};

export function DeadlineBadge({ state }: { state: DeadlineState }) {
  const { tone, label } = DEADLINE[state];
  return <StatusBadge severity={tone}>{label}</StatusBadge>;
}
