"use client";

import { useActionState } from "react";
import { inviteAction, type InviteState } from "@/app/actions/members";
import { ROLE_LABEL } from "@/lib/labels";

export function InviteForm({
  roles,
  facilities,
}: {
  roles: string[];
  facilities: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteAction, {
    ok: true,
    message: "",
  });
  return (
    <form action={action} className="space-y-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-email" className="text-xs font-semibold text-slate-600">
            Email
          </label>
          <input
            id="invite-email"
            type="email"
            name="email"
            required
            maxLength={200}
            className="rounded-control border border-line px-2 py-1.5"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-role" className="text-xs font-semibold text-slate-600">
            Role
          </label>
          <select
            id="invite-role"
            name="role"
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r] ?? r}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-facility" className="text-xs font-semibold text-slate-600">
            Facility
          </label>
          <select
            id="invite-facility"
            name="facilityId"
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            <option value="">Network-wide (network administrator only)</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create invitation"}
        </button>
      </div>
      {state.message ? (
        <div
          role={state.ok ? "status" : "alert"}
          className={
            state.ok
              ? "rounded-control border border-line bg-ivory p-2"
              : "rounded-control border border-critical/40 bg-critical-bg p-2 text-critical"
          }
        >
          <p>{state.message}</p>
          {state.link ? <p className="mt-1 break-all font-mono text-xs">{state.link}</p> : null}
        </div>
      ) : null}
    </form>
  );
}
