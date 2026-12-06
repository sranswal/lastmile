import { StatusBadge, type Severity } from "@/components/ui/status-badge";
import type { Urgency } from "@/domain/procurement";

const U: Record<Urgency, { tone: Severity; label: string }> = {
  emergency: { tone: "critical", label: "Emergency supply needed" },
  order_now: { tone: "critical", label: "Order now" },
  order_soon: { tone: "warning", label: "Order soon" },
  planned: { tone: "info", label: "Planned replenishment" },
};

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  return <StatusBadge severity={U[urgency].tone}>{U[urgency].label}</StatusBadge>;
}

const ORDER: Record<string, { tone: Severity; label: string }> = {
  requested: { tone: "warning", label: "Requested, awaiting confirmation" },
  confirmed: { tone: "info", label: "Confirmed with supplier" },
  delayed: { tone: "critical", label: "Delayed, not counted" },
  received: { tone: "healthy", label: "Received" },
  cancelled: { tone: "inactive", label: "Cancelled" },
};

export function OrderStatusBadge({ status }: { status: string }) {
  const s = ORDER[status] ?? { tone: "inactive" as const, label: status };
  return <StatusBadge severity={s.tone}>{s.label}</StatusBadge>;
}
