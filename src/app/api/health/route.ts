export const dynamic = "force-dynamic";

/** Liveness probe. Deliberately independent of the database so it reports only that the server is up. */
export function GET() {
  return Response.json({ status: "ok" });
}
