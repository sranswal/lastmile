import "server-only";
import { requireActor } from "./auth/session";

/**
 * The workspace whose records the current request may see, taken from the signed-in user's
 * membership. Operational and exploration records are isolated by facility.workspace.
 */
export async function currentWorkspace(): Promise<string> {
  return (await requireActor()).workspace;
}
