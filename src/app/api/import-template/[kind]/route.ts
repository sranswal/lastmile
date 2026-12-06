import { toCsv } from "@/lib/csv";
import { getSession } from "@/server/auth/session";
import { IMPORT_CONTRACTS, isImportKind } from "@/server/imports/contracts";

export const dynamic = "force-dynamic";

/**
 * A header-only CSV template generated from the import contract. Example values are shown on the
 * Data page rather than in the file, so a template can never be applied with sample rows in it.
 */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { actor } = await getSession();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  if (actor.guest) return new Response("Not available to guests", { status: 403 });
  const kind = (await params).kind.replace(/\.csv$/, "");
  if (!isImportKind(kind)) return new Response("Not found", { status: 404 });
  const csv = toCsv(
    IMPORT_CONTRACTS[kind].columns.map((c) => c.name),
    [],
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="lastmile-template-${kind}.csv"`,
      "cache-control": "no-store",
    },
  });
}
