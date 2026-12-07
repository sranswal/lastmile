"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  AccessRequestError,
  decideAccessRequest,
  submitAccessRequest,
  withdrawAccessRequest,
} from "@/server/auth/access-requests";
import { ForbiddenError } from "@/server/auth/permissions";
import { getSession, requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export interface AccessFormState {
  ok: boolean;
  message: string;
}

/** A signed-in, active account. Workspace membership is not required (that is what is requested). */
async function requireAccount() {
  const { user, actor } = await getSession();
  if (actor?.guest || !user) redirect("/sign-in");
  if (user.status !== "active") redirect("/no-access");
  return user;
}

const text = (form: FormData, k: string) => String(form.get(k) ?? "");

export async function requestAccessAction(
  _: AccessFormState,
  form: FormData,
): Promise<AccessFormState> {
  const user = await requireAccount();
  try {
    await submitAccessRequest(getPool(), user, {
      workspace: text(form, "workspace") as "operational" | "exploration",
      displayName: text(form, "displayName"),
      organization: text(form, "organization"),
      facilityNote: text(form, "facilityNote"),
      requestedRole: text(form, "requestedRole") as "unsure",
      reason: text(form, "reason"),
    });
  } catch (e) {
    if (e instanceof AccessRequestError || e instanceof ForbiddenError)
      return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/no-access");
  return {
    ok: true,
    message:
      "Your request was sent. A network administrator will review it; you will see the decision here.",
  };
}

export async function withdrawAccessRequestAction(form: FormData): Promise<void> {
  const user = await requireAccount();
  const id = z.string().uuid().safeParse(form.get("requestId"));
  if (id.success) {
    try {
      await withdrawAccessRequest(getPool(), user, id.data);
    } catch (e) {
      if (!(e instanceof AccessRequestError)) throw e;
    }
  }
  revalidatePath("/no-access");
}

export async function decideAccessRequestAction(
  _: AccessFormState,
  form: FormData,
): Promise<AccessFormState> {
  const actor = await requireMember();
  const decision = text(form, "decision");
  try {
    await decideAccessRequest(
      getPool(),
      actor,
      decision === "approve"
        ? {
            decision: "approve",
            requestId: text(form, "requestId"),
            role: text(form, "role") as "read_only_analyst",
            facilityId: text(form, "facilityId"),
            note: text(form, "note"),
          }
        : { decision: "reject", requestId: text(form, "requestId"), note: text(form, "note") },
    );
  } catch (e) {
    if (e instanceof AccessRequestError || e instanceof ForbiddenError)
      return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/members");
  return {
    ok: true,
    message: decision === "approve" ? "Access granted." : "Request declined.",
  };
}
