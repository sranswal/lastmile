"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/app/actions/transfers";
import { cn } from "@/lib/cn";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Form for one consequential action. Each attempt carries an idempotency key, so a double click or a
 * network retry cannot apply the action twice; a new key is issued only after a completed attempt.
 */
export function ActionForm({
  action,
  hidden,
  submitLabel,
  pendingLabel,
  confirm,
  tone = "primary",
  children,
  className,
}: {
  action: Action;
  hidden: Record<string, string>;
  submitLabel: string;
  pendingLabel?: string;
  /** Shown in a confirmation dialog before submitting. */
  confirm?: string;
  tone?: "primary" | "secondary" | "danger";
  children?: React.ReactNode;
  className?: string;
}) {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [state, formAction, pending] = useActionState(
    async (prev: ActionState, form: FormData) => {
      const result = await action(prev, form);
      if (result.ok) setKey(crypto.randomUUID());
      return result;
    },
    { ok: true, message: "" },
  );

  return (
    <form
      action={formAction}
      className={cn("space-y-2", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="idempotencyKey" value={key} />
      {children}
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "rounded-control px-4 py-2 text-sm font-semibold disabled:opacity-60",
          tone === "primary" && "bg-forest-900 text-white hover:bg-forest-800",
          tone === "secondary" &&
            "border border-forest-900 bg-white text-forest-900 hover:bg-forest-100",
          tone === "danger" && "border border-critical bg-white text-critical hover:bg-critical-bg",
        )}
      >
        {pending ? (pendingLabel ?? "Working…") : submitLabel}
      </button>
      {state.message ? (
        <p
          role={state.ok ? "status" : "alert"}
          className={cn("text-sm", state.ok ? "text-healthy" : "text-critical")}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
