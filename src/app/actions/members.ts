"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ForbiddenError, ROLES } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { createInvitation, disableUser } from "@/server/auth/users";
import { getPool } from "@/server/db/pool";

export interface InviteState {
  ok: boolean;
  message: string;
  /** Shown once to the inviter; only the token's hash is stored. */
  link?: string;
}

export async function inviteAction(_: InviteState, form: FormData): Promise<InviteState> {
  try {
    const actor = await requireMember();
    const input = z
      .object({
        email: z.string().trim().email().max(200),
        role: z.enum(ROLES),
        facilityId: z.string().uuid().or(z.literal("")),
      })
      .parse({
        email: form.get("email"),
        role: form.get("role"),
        facilityId: form.get("facilityId") ?? "",
      });
    const { token, expiresAt } = await createInvitation(getPool(), actor, {
      email: input.email,
      role: input.role,
      facilityId: input.facilityId || null,
    });
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
    const proto =
      h.get("x-forwarded-proto") ??
      (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    revalidatePath("/members");
    return {
      ok: true,
      message: `Invitation created for ${input.email}. It expires ${expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC. Share this link with them directly; it is shown only once.`,
      link: `${proto}://${host}/invite/${token}`,
    };
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: e.message };
    if (e instanceof z.ZodError)
      return { ok: false, message: "Enter a valid email address and role." };
    return {
      ok: false,
      message: e instanceof Error ? e.message : "The invitation could not be created.",
    };
  }
}

export async function disableUserAction(form: FormData): Promise<void> {
  const actor = await requireMember();
  await disableUser(getPool(), actor, z.string().uuid().parse(form.get("userId")));
  revalidatePath("/members");
}
