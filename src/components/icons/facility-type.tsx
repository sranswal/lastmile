import { facilityIcon, SUPPLY_ICONS, type SupplyKey } from "./registry";

/** A facility type as icon plus text. The icon is decorative; the text always names the type. */
export function FacilityTypeLabel({ type, className }: { type: string; className?: string }) {
  const { icon: Icon, label } = facilityIcon(type);
  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ""}`}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}

/** A supply-chain term (supplier, batch, transport, cold chain, ...) as icon plus text. */
export function SupplyLabel({
  kind,
  children,
  className,
}: {
  kind: SupplyKey;
  children?: React.ReactNode;
  className?: string;
}) {
  const { icon: Icon, label } = SUPPLY_ICONS[kind];
  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ""}`}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {children ?? label}
    </span>
  );
}
