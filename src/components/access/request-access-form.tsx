"use client";

import { useActionState } from "react";
import { requestAccessAction, type AccessFormState } from "@/app/actions/access";

const ROLE_OPTIONS: [string, string][] = [
  ["unsure", "Not sure: let the administrator decide"],
  ["read_only_analyst", "View forecasts and reports (read-only analyst)"],
  ["inventory_operator", "Record stock and dispatch transfers (inventory operator)"],
  ["transfer_approver", "Approve transfers (transfer approver)"],
  ["procurement_officer", "Plan and confirm orders (procurement officer)"],
  ["facility_administrator", "Manage a facility's people (facility administrator)"],
];

const field = "mt-1 w-full rounded-control border border-line bg-white px-3 py-2 text-sm";

/** Request access to a workspace. The email comes from the verified sign-in, not this form. */
export function RequestAccessForm({
  email,
  defaultName,
  workspaces,
}: {
  email: string;
  defaultName: string;
  workspaces: { value: "operational" | "exploration"; label: string }[];
}) {
  const [state, action, pending] = useActionState<AccessFormState, FormData>(requestAccessAction, {
    ok: false,
    message: "",
  });
  if (state.ok)
    return (
      <p role="status" className="rounded-control border border-line bg-healthy-bg p-3 text-sm">
        {state.message}
      </p>
    );
  return (
    <form action={action} className="space-y-3 text-sm">
      <p className="text-xs text-slate-600">
        Requesting as <span className="font-semibold text-ink">{email}</span> (verified). A request
        grants nothing until a network administrator approves it and chooses your role and facility.
      </p>
      <label className="block">
        <span className="font-semibold">Workspace</span>
        <select name="workspace" required className={field} defaultValue={workspaces[0]?.value}>
          {workspaces.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="font-semibold">Your name</span>
        <input
          name="displayName"
          required
          maxLength={120}
          defaultValue={defaultName}
          className={field}
        />
      </label>
      <label className="block">
        <span className="font-semibold">Organization</span>
        <input
          name="organization"
          required
          maxLength={160}
          placeholder="Health department, hospital, or programme"
          className={field}
        />
      </label>
      <label className="block">
        <span className="font-semibold">Facility (optional)</span>
        <input
          name="facilityNote"
          maxLength={160}
          placeholder="The facility you work at or support"
          className={field}
        />
      </label>
      <label className="block">
        <span className="font-semibold">What you need to do</span>
        <select name="requestedRole" required className={field} defaultValue="unsure">
          {ROLE_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="font-semibold">Reason</span>
        <textarea
          name="reason"
          required
          minLength={10}
          maxLength={1000}
          rows={3}
          placeholder="Briefly, why you need access. Do not include patient information."
          className={field}
        />
      </label>
      {state.message ? (
        <p
          role="alert"
          className="rounded-control border border-critical/40 bg-critical-bg p-2 text-critical"
        >
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Request access"}
      </button>
    </form>
  );
}
