import { AppShell } from "@/components/shell/app-shell";
import { getSession, requireActor } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** Every page in this group requires a signed-in user with a membership in the active workspace. */
export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const { user, guest } = await getSession();
  return (
    <AppShell
      user={{
        email: actor.email,
        workspace: actor.workspace,
        workspaces: user?.workspaces ?? [actor.workspace],
        roles: [...new Set(actor.grants.map((g) => g.role))],
        guestUntil: guest ? guest.expires.toISOString() : null,
      }}
    >
      {children}
    </AppShell>
  );
}
