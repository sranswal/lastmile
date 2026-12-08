"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession, sessionCookieOptions, WORKSPACE_COOKIE } from "@/server/auth/session";

/** Switches to another workspace the user is a member of. Membership is re-checked on every request. */
export async function switchWorkspace(form: FormData): Promise<void> {
  const { user } = await getSession();
  const workspace = String(form.get("workspace") ?? "");
  if (!user || !user.workspaces.includes(workspace)) redirect("/no-access");
  (await cookies()).set(WORKSPACE_COOKIE, workspace, sessionCookieOptions());
  redirect("/pulse");
}
