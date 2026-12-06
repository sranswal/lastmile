"use server";
import { revalidatePath } from "next/cache";
import { POLICY_GROUPS, setPath } from "@/domain/policy-fields";
import { ForbiddenError } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { activatePolicy, loadActivePolicy, PolicyError } from "@/server/policy/service";
import type { ActionState } from "./transfers";

/** Builds the proposed policy from the form on top of the active one, then validates and activates it. */
export async function activatePolicyAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    const pool = getPool();
    const current = await loadActivePolicy(pool, actor.workspace);
    const { version: _v, ...base } = current;
    void _v;
    let next: Record<string, unknown> = base as unknown as Record<string, unknown>;
    for (const f of POLICY_GROUPS.flatMap((g) => g.fields)) {
      const raw = String(form.get(f.path) ?? "").trim();
      next = setPath(next, f.path, raw === "" ? NaN : Number(raw));
    }
    const model = String(form.get("demandModel") ?? "");
    next = setPath(next, "demandModel", model);
    const r = await activatePolicy(pool, actor, {
      parameters: next,
      note: String(form.get("note") ?? ""),
      confirmed: form.get("confirm") === "on",
    });
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: `Policy ${r.version} is active (${r.changes} parameter${r.changes === 1 ? "" : "s"} changed). Forecasts and recommendations now use it.`,
    };
  } catch (e) {
    if (e instanceof ForbiddenError)
      return { ok: false, message: "Only network administrators can change policy." };
    if (e instanceof PolicyError)
      return { ok: false, message: [e.message, ...e.problems].join(" ") };
    console.error("Policy activation failed", e instanceof Error ? e.message : e);
    return { ok: false, message: "Something went wrong. The policy was not changed." };
  }
}
