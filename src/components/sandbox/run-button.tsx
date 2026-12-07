"use client";

import { useFormStatus } from "react-dom";

/** Submit button for scenario forms that shows progress while the run is computed. */
export function RunButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800 disabled:cursor-wait disabled:opacity-70"
    >
      {pending ? "Running scenario…" : label}
    </button>
  );
}
