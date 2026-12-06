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

export const FACILITY_TYPE_LABEL: Record<string, string> = {
  regional_warehouse: "District hub",
  tertiary_hospital: "Tertiary hospital",
  district_hospital: "District hospital",
  sub_district_hospital: "Sub-district hospital",
  community_health_centre: "Community health centre",
  primary_health_centre: "Primary health centre",
};
