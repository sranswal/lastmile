import Link from "next/link";
import { notFound } from "next/navigation";
import { applyImportAction } from "@/app/actions/imports";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtInt } from "@/lib/format";
import type { ConsumptionRow, RowError, StockRow } from "@/server/imports/service";
import { IMPORT_CONTRACTS, isImportKind } from "@/server/imports/contracts";
import { MASTER_KINDS, type MasterRow } from "@/server/imports/master";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import preview" };

export default async function ImportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { id } = await params;
  const { message } = await searchParams;
  const actor = await requireMember({ page: true });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { rows } = await getPool().query<{
    kind: string;
    file_name: string;
    status: string;
    row_count: number;
    rows: (ConsumptionRow | StockRow | MasterRow)[];
    errors: RowError[];
    summary: { applied: number; unchanged: number } | null;
    created_at: Date;
  }>(
    "SELECT kind, file_name, status, row_count, rows, errors, summary, created_at FROM data_import WHERE id = $1 AND workspace = $2",
    [id, actor.workspace],
  );
  const imp = rows[0];
  if (!imp) notFound();
  const stock = imp.kind === "stock_count";
  const master = (MASTER_KINDS as string[]).includes(imp.kind);
  const contract = isImportKind(imp.kind) ? IMPORT_CONTRACTS[imp.kind] : null;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/data" className="underline">
          Data
        </Link>{" "}
        / {imp.file_name}
      </nav>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            Import preview: {imp.file_name}
          </h1>
          <p className="text-sm text-slate-600">
            {contract?.label ?? imp.kind} · {imp.row_count} rows · {imp.rows.length} valid ·{" "}
            {imp.errors.length} with errors
          </p>
        </div>
        <StatusBadge
          severity={imp.status === "applied" ? "healthy" : imp.errors.length ? "critical" : "info"}
        >
          {imp.status === "applied"
            ? "Applied"
            : imp.errors.length
              ? "Has errors"
              : "Ready to apply"}
        </StatusBadge>
      </header>
      {message ? (
        <p role="status" className="mb-4 rounded-control border border-line bg-surface p-2 text-sm">
          {message}
        </p>
      ) : null}

      {imp.errors.length > 0 ? (
        <section
          aria-labelledby="errors"
          className="mb-6 rounded-panel border border-critical/40 bg-critical-bg p-4"
        >
          <h2 id="errors" className="mb-1 font-display text-base font-semibold text-critical">
            Problems to fix
          </h2>
          <p className="mb-2 text-sm">
            Files with errors are not applied. Correct these rows and upload the file again.
          </p>
          <ul className="max-h-72 list-disc overflow-auto pl-5 text-sm">
            {imp.errors.slice(0, 200).map((e) => (
              <li key={e.line}>
                Line {e.line}: {e.message}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {imp.status === "previewed" && imp.errors.length === 0 ? (
        <form action={applyImportAction} className="mb-6">
          <input type="hidden" name="importId" value={id} />
          <button
            type="submit"
            className="rounded-control bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800"
          >
            Apply {imp.rows.length} row(s)
          </button>
          <p className="mt-1 text-xs text-slate-600">
            {master
              ? (contract?.effect ?? "")
              : stock
                ? "Each count is applied as a stock adjustment against the balance at that moment, recorded in the ledger and the audit trail."
                : "New records are added; existing identical records are left as they are."}
          </p>
        </form>
      ) : null}
      {imp.summary ? (
        <p className="mb-4 text-sm">
          Applied {imp.summary.applied}; {imp.summary.unchanged} unchanged.
        </p>
      ) : null}

      {master && contract ? (
        <section aria-labelledby="rows">
          <h2 id="rows" className="mb-2 font-display text-base font-semibold text-forest-900">
            Valid rows
          </h2>
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Rows that passed validation</caption>
              <thead className="text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Line
                  </th>
                  {contract.columns.map((c) => (
                    <th key={c.name} scope="col" className="px-3 py-2">
                      {c.name.replace(/_/g, " ")}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {(imp.rows as MasterRow[]).slice(0, 300).map((r) => (
                  <tr key={r.line}>
                    <td className="px-3 py-1.5">{r.line}</td>
                    {contract.columns.map((c, i) => (
                      <td key={c.name} className="px-3 py-1.5">
                        {r.cells[i] ?? ""}
                      </td>
                    ))}
                    <td className="px-3 py-1.5">
                      {r.action === "same" ? "Already recorded, skipped" : "Add"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {imp.rows.length > 300 ? (
            <p className="mt-1 text-xs text-slate-600">
              Showing the first 300 of {imp.rows.length} rows.
            </p>
          ) : null}
        </section>
      ) : (
        <section aria-labelledby="rows">
          <h2 id="rows" className="mb-2 font-display text-base font-semibold text-forest-900">
            Valid rows
          </h2>
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Rows that passed validation</caption>
              <thead className="text-xs uppercase tracking-wide text-slate-600">
                {stock ? (
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Line
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Batch
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Recorded
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Counted
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Change
                    </th>
                  </tr>
                ) : (
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Line
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Date
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Quantity
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Action
                    </th>
                  </tr>
                )}
              </thead>
              <tbody className="tabular divide-y divide-line">
                {imp.rows.slice(0, 300).map((r) =>
                  stock ? (
                    <tr key={r.line}>
                      <td className="px-3 py-1.5">{r.line}</td>
                      <td className="px-3 py-1.5 font-mono text-xs">
                        {(r as StockRow).batchNumber}
                      </td>
                      <td className="px-3 py-1.5 text-right">{fmtInt((r as StockRow).current)}</td>
                      <td className="px-3 py-1.5 text-right">{fmtInt((r as StockRow).counted)}</td>
                      <td className="px-3 py-1.5 text-right">
                        {(r as StockRow).delta > 0 ? "+" : ""}
                        {fmtInt((r as StockRow).delta)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.line}>
                      <td className="px-3 py-1.5">{r.line}</td>
                      <td className="px-3 py-1.5">{(r as ConsumptionRow).day}</td>
                      <td className="px-3 py-1.5 text-right">
                        {fmtInt((r as ConsumptionRow).quantity)}
                      </td>
                      <td className="px-3 py-1.5">{(r as ConsumptionRow).status}</td>
                      <td className="px-3 py-1.5">
                        {(r as ConsumptionRow).action === "same" ? "Already recorded" : "Add"}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
