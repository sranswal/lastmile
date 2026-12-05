import { AlertOctagon, AlertTriangle, CheckCircle2, Info, MinusCircle } from "lucide-react";
import { cn } from "@/lib/cn";

export type Severity = "critical" | "warning" | "healthy" | "info" | "inactive";

const STYLES: Record<Severity, { box: string; Icon: typeof Info }> = {
  critical: { box: "bg-critical-bg text-critical border-critical/30", Icon: AlertOctagon },
  warning: { box: "bg-warning-bg text-warning border-warning/30", Icon: AlertTriangle },
  healthy: { box: "bg-healthy-bg text-healthy border-healthy/30", Icon: CheckCircle2 },
  info: { box: "bg-info-bg text-info border-info/30", Icon: Info },
  inactive: { box: "bg-inactive-bg text-inactive border-inactive/30", Icon: MinusCircle },
};

/** Risk and status indicator. Always renders an icon and a text label, never color alone. */
export function StatusBadge({
  severity,
  children,
  className,
}: {
  severity: Severity;
  children: React.ReactNode;
  className?: string;
}) {
  const { box, Icon } = STYLES[severity];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-control border px-2 py-0.5 text-xs font-semibold",
        box,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {children}
    </span>
  );
}
