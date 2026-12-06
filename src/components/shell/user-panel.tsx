import { switchWorkspace } from "@/app/actions/session";
import { ROLE_LABEL } from "@/lib/labels";
import { SignOutButton } from "./sign-out-button";

export interface ShellUser {
  email: string;
  workspace: string;
  workspaces: string[];
  roles: string[];
}

const WORKSPACE_LABEL: Record<string, string> = {
  operational: "Operational",
  exploration: "Exploration (simulated)",
};

export function UserPanel({ user, idSuffix = "" }: { user: ShellUser; idSuffix?: string }) {
  const selectId = `workspace${idSuffix}`;
  return (
    <div className="border-t border-forest-800 px-4 py-3 text-xs text-forest-100">
      <p className="truncate font-semibold text-white" title={user.email}>
        {user.email}
      </p>
      <p className="mt-0.5">{user.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ")}</p>
      {user.workspaces.length > 1 ? (
        <form action={switchWorkspace} className="mt-2 flex items-center gap-2">
          <label className="sr-only" htmlFor={selectId}>
            Workspace
          </label>
          <select
            id={selectId}
            name="workspace"
            defaultValue={user.workspace}
            className="min-w-0 flex-1 rounded-control bg-forest-800 px-2 py-1 text-white"
          >
            {user.workspaces.map((w) => (
              <option key={w} value={w}>
                {WORKSPACE_LABEL[w] ?? w}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-control border border-forest-700 px-2 py-1 hover:bg-forest-800"
          >
            Switch
          </button>
        </form>
      ) : (
        <p className="mt-0.5">{WORKSPACE_LABEL[user.workspace] ?? user.workspace}</p>
      )}
      <SignOutButton />
    </div>
  );
}
