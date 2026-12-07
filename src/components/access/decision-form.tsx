"use client";

import { useActionState, useId } from "react";
import { decideAccessRequestAction, type AccessFormState } from "@/app/actions/access";

const field = "rounded-control border border-line bg-white px-2 py-1 text-sm";

/** Approve (with an explicit role and facility) or decline one pending access request. */
export function DecisionForm({
  requestId,
  requestedRole,
  roles,
  facilities,
}: {
  requestId: string;
  requestedRole: string;
  roles: { value: string; label: string }[];
  facilities: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<AccessFormState, FormData>(
    decideAccessRequestAction,
    { ok: false, message: "" },
  );
  const id = useId();
  if (state.ok)
    return (
      <p role="status" className="text-sm text-healthy">
        {state.message}
      </p>
    );
  const suggested = roles.some((r) => r.value === requestedRole) ? requestedRole : "";
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 text-sm">
      <input type="hidden" name="requestId" value={requestId} />
      <div className="flex flex-col">
        <label htmlFor={`${id}-role`} className="text-xs text-slate-600">
          Grant as
        </label>
        <select id={`${id}-role`} name="role" defaultValue={suggested} className={field}>
          <option value="" disabled>
            Choose a role
          </option>
          {roles.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col">
        <label htmlFor={`${id}-facility`} className="text-xs text-slate-600">
          Scoped to
        </label>
        <select id={`${id}-facility`} name="facilityId" defaultValue="" className={field}>
          <option value="" disabled>
            Choose a facility
          </option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <label className="flex min-w-40 flex-1 flex-col">
        <span className="text-xs text-slate-600">Note (optional, shown to the requester)</span>
        <input name="note" maxLength={500} className={field} />
      </label>
      <button
        type="submit"
        name="decision"
        value="approve"
        disabled={pending}
        className="rounded-control bg-forest-900 px-3 py-1.5 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
      >
        Approve
      </button>
      <button
        type="submit"
        name="decision"
        value="reject"
        disabled={pending}
        className="rounded-control border border-critical px-3 py-1.5 font-semibold text-critical hover:bg-critical-bg disabled:opacity-60"
      >
        Decline
      </button>
      {state.message ? (
        <p role="alert" className="w-full text-critical">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
