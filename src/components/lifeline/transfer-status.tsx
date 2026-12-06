import { StatusBadge, type Severity } from "@/components/ui/status-badge";
import { TRANSFER_STATUS_LABEL } from "@/lib/labels";

const TONE: Record<string, Severity> = {
  pending_approval: "warning",
  reserved: "info",
  dispatched: "info",
  in_transit: "info",
  delivered: "healthy",
  reconciled: "healthy",
  rejected: "inactive",
  cancelled: "inactive",
};

export function TransferStatusBadge({ status }: { status: string }) {
  return (
    <StatusBadge severity={TONE[status] ?? "inactive"}>
      {TRANSFER_STATUS_LABEL[status] ?? status}
    </StatusBadge>
  );
}
