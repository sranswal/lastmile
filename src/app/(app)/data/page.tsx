import Link from "next/link";
import { uploadImportAction } from "@/app/actions/imports";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtAge } from "@/lib/format";
import { getSnapshot } from "@/server/analytics/load";
import { summarizeNetwork } from "@/server/analytics/summary";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { IMPORT_CONTRACTS, IMPORT_KINDS, type ImportKind } from "@/server/imports/contracts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Data" };

export default async function DataPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const actor = await requireMember({ page: true });
  const snapshot = await getSnapshot();
  const summary = summarizeNetwork(snapshot);
  const canImport = actor.grants.some(
    (g) => g.facilityId === null || can(actor, "inventory.adjust", { facilityId: g.facilityId }),
  );
  const canManage = can(actor, "network.manage");
  const importable: ImportKind[] = IMPORT_KINDS.filter((k) =>
    ["opening_stock", "consumption", "stock_count"].includes(k) ? canImport : canManage,
  );
  const imports = await getPool().query<{
    id: string;
    kind: string;
    file_name: string;
    status: string;
    row_count: number;
    created_at: Date;
    errors: unknown[];
  }>(
    "SELECT id, kind, file_name, status, row_count, created_at, errors FROM data_import WHERE workspace = $1 ORDER BY created_at DESC LIMIT 15",
    [actor.workspace],
  );
  const missing = snapshot.pairs.filter((p) => p.assessment.demand.missingDays > 0);
  const censored = snapshot.pairs.filter((p) => p.assessment.demand.censoredDays > 0);

  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Data</h1>
        <p className="text-sm text-slate-600">Data quality, CSV export, and validated CSV import</p>
      </header>

      <section
        aria-labelledby="quality"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <h2 id="quality" className="mb-2 font-display text-base font-semibold text-forest-900">
          Data quality
        </h2>
        <ul className="space-y-1 text-sm">
          <li>
            <StatusBadge
              severity={summary.dataQuality.staleFacilities.length ? "warning" : "healthy"}
            >
              {summary.dataQuality.staleFacilities.length} stale
            </StatusBadge>{" "}
            Facilities whose inventory report is older than 72 hours
            {summary.dataQuality.staleFacilities.length
              ? `: ${summary.dataQuality.staleFacilities.map((f) => f.name).join(", ")}`
              : ""}
            .
          </li>
          <li>
            <StatusBadge
              severity={summary.dataQuality.insufficientEvidencePairs ? "warning" : "healthy"}
            >
              {summary.dataQuality.insufficientEvidencePairs} unforecastable
            </StatusBadge>{" "}
            Medicines with too little history to forecast.{" "}
            <Link className="underline" href="/foresight?risk=unknown">
              Review
            </Link>
          </li>
          <li>
            <StatusBadge severity={missing.length ? "info" : "healthy"}>
              {missing.length} with gaps
            </StatusBadge>{" "}
            Medicines with days that have no consumption record (excluded from demand, not read as
            zero).
          </li>
          <li>
            <StatusBadge severity={censored.length ? "info" : "healthy"}>
              {censored.length} with stockout days
            </StatusBadge>{" "}
            Medicines whose history includes days when stock ran out (treated as a lower bound on
            demand).
          </li>
          <li>
            <StatusBadge severity="inactive">
              {summary.dataQuality.expiredUnitsOnHand} expired
            </StatusBadge>{" "}
            Expired units still on hand, excluded from usable stock.
          </li>
        </ul>
        <p className="mt-2 text-xs text-slate-600">
          Last reports:{" "}
          {snapshot.facilities
            .map(
              (f) =>
                `${f.code.replace(/^[A-Z]+-/, "")} ${fmtAge(f.inventoryUpdatedAt ? (snapshot.generatedAt.getTime() - f.inventoryUpdatedAt.getTime()) / 3_600_000 : null)}`,
            )
            .join(" · ")}
        </p>
      </section>

      <section
        aria-labelledby="export"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <h2 id="export" className="mb-2 font-display text-base font-semibold text-forest-900">
          Export
        </h2>
        <ul className="flex flex-wrap gap-3 text-sm">
          <li>
            <a className="font-semibold text-forest-900 underline" href="/api/export/inventory.csv">
              Inventory by batch (CSV)
            </a>
          </li>
          <li>
            <a className="font-semibold text-forest-900 underline" href="/api/export/forecast.csv">
              Stockout forecasts (CSV)
            </a>
          </li>
          <li>
            <a className="font-semibold text-forest-900 underline" href="/api/export/transfers.csv">
              Transfers (CSV)
            </a>
          </li>
        </ul>
      </section>

      <section
        aria-labelledby="import"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <h2 id="import" className="mb-2 font-display text-base font-semibold text-forest-900">
          Import
        </h2>
        {error ? (
          <p
            role="alert"
            className="mb-2 rounded-control border border-critical/40 bg-critical-bg p-2 text-sm text-critical"
          >
            {error}
          </p>
        ) : null}
        {importable.length > 0 ? (
          <form action={uploadImportAction} className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">Type</span>
              <select
                name="kind"
                className="rounded-control border border-line bg-white px-2 py-1.5"
              >
                {importable.map((k) => (
                  <option key={k} value={k}>
                    {IMPORT_CONTRACTS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">CSV file (up to 1 MB)</span>
              <input type="file" name="file" accept=".csv,text/csv" required className="text-sm" />
            </label>
            <button
              type="submit"
              className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800"
            >
              Check file
            </button>
          </form>
        ) : (
          <p className="text-sm text-slate-600">
            Importing needs an inventory operator or administrator role.
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-forest-800 underline">
            File formats and templates
          </summary>
          <p className="mt-2 text-xs text-slate-600">
            For a new network, import in this order: facilities, medicines, suppliers, supplier
            items, routes, opening stock, then consumption history. Templates contain the header row
            only.
          </p>
          <div className="mt-2 space-y-3">
            {IMPORT_KINDS.map((k) => {
              const c = IMPORT_CONTRACTS[k];
              return (
                <section
                  key={k}
                  aria-labelledby={`fmt-${k}`}
                  className="rounded-control border border-line p-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 id={`fmt-${k}`} className="font-semibold text-forest-900">
                      {c.label}
                    </h3>
                    <a className="text-forest-800 underline" href={`/api/import-template/${k}.csv`}>
                      Download template
                    </a>
                  </div>
                  <p className="text-xs text-slate-600">{c.effect}</p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[32rem] text-left text-xs">
                      <caption className="sr-only">Columns for {c.label}</caption>
                      <thead className="text-slate-600">
                        <tr>
                          <th scope="col" className="py-1 pr-2">
                            Column
                          </th>
                          <th scope="col" className="py-1 pr-2">
                            Meaning
                          </th>
                          <th scope="col" className="py-1">
                            Example
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {c.columns.map((col) => (
                          <tr key={col.name}>
                            <td className="py-1 pr-2 font-mono">
                              {col.name}
                              {col.required ? "" : " (optional)"}
                            </td>
                            <td className="py-1 pr-2">{col.description}</td>
                            <td className="py-1 font-mono">{col.example || "blank"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        </details>{" "}
        <p className="mt-2 text-xs text-slate-600">
          Files are checked and previewed first. Nothing changes until you apply a preview with no
          errors. The same file cannot be applied twice.
        </p>
      </section>

      <section aria-labelledby="history">
        <h2 id="history" className="mb-2 font-display text-base font-semibold text-forest-900">
          Recent imports
        </h2>
        {imports.rows.length === 0 ? (
          <p className="text-sm text-slate-600">No imports yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface text-sm">
            {imports.rows.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <Link
                  href={`/data/imports/${i.id}`}
                  className="font-semibold text-forest-900 underline"
                >
                  {i.file_name}
                </Link>
                <span className="text-xs text-slate-600">
                  {i.kind.replace("_", " ")} · {i.row_count} rows · {i.errors.length} errors ·{" "}
                  {i.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
