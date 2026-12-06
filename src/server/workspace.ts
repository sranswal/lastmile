/**
 * The workspace whose records the current request may see. Operational and exploration records are
 * isolated by facility.workspace. Until session-based membership is wired in, requests resolve to
 * the simulated exploration workspace.
 */
export function currentWorkspace(): string {
  return "exploration";
}
