const intFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});

export const fmtInt = (n: number) => intFmt.format(Math.round(n));
export const fmtDec = (n: number) => oneDecimal.format(n);

/** "9.2 days", or a statement when none is projected within the horizon. */
export function fmtDays(days: number | null, horizonDays: number): string {
  return days === null ? `None within ${horizonDays} days` : `${fmtDec(days)} days`;
}

export function fmtAge(hours: number | null): string {
  if (hours === null) return "Unknown";
  if (hours < 1) return "Under 1 hour ago";
  if (hours < 48) return `${Math.round(hours)} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/*
 * Formatting is locale-fixed ("en") and never reads the runtime time zone, so server and browser
 * render identical text.
 */

const moneyWhole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const moneyCents = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const moneyFine = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/**
 * A monetary amount with its currency code, e.g. "USD 27". Unknown amounts read "Unavailable",
 * never zero. Without a configured currency the figure is marked as having no currency.
 * `precision: "unit"` keeps small per-unit prices readable (0.0300).
 */
export function fmtMoney(
  value: number | null | undefined,
  currency: string | null,
  precision: "total" | "unit" = "total",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Unavailable";
  const f =
    precision === "unit"
      ? Math.abs(value) < 1
        ? moneyFine
        : moneyCents
      : Math.abs(value) >= 100
        ? moneyWhole
        : moneyCents;
  const n = f.format(value);
  return currency ? `${currency} ${n}` : `${n} (no currency set)`;
}

/** Hours as a readable duration: "5.5 h" under two days, otherwise "23 d 18 h". */
export function fmtDuration(hours: number): string {
  const h = Math.abs(hours);
  if (h < 48) return `${fmtDec(h)} h`;
  const days = Math.floor(h / 24);
  const rest = Math.round(h - days * 24);
  return rest === 0 || rest === 24 ? `${days + (rest === 24 ? 1 : 0)} d` : `${days} d ${rest} h`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-03-12" as "12 Mar 2026". Calendar dates have no time zone. */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A timestamp in UTC, e.g. "12 Mar 2026, 14:05 UTC". */
export function fmtDateTime(at: Date | string): string {
  const t = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(t.getTime())) return String(at);
  const iso = t.toISOString();
  return `${fmtDate(iso)}, ${iso.slice(11, 16)} UTC`;
}

export const FACILITY_TYPE_LABEL: Record<string, string> = {
  regional_warehouse: "District hub",
  tertiary_hospital: "Tertiary hospital",
  district_hospital: "District hospital",
  sub_district_hospital: "Sub-district hospital",
  community_health_centre: "Community health centre",
  primary_health_centre: "Primary health centre",
};
