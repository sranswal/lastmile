"use client";

import { useRef, useState } from "react";

/**
 * Ends the signed-in session, then starts a read-only demo session. The two never coexist: the
 * server refuses to start a demo while a member session cookie is present.
 */
export function SwitchToDemoButton() {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form ref={form} action="/api/guest" method="post">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await fetch("/api/auth/session", { method: "DELETE" });
          form.current?.submit();
        }}
        className="font-semibold text-forest-800 underline disabled:opacity-60"
      >
        {busy ? "Opening the demo…" : "Sign out and explore the demo"}
      </button>
    </form>
  );
}
