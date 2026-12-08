"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Ends the session on the server (member and demo cookies alike), then leaves: members return to
 * sign-in, demo visitors to the public landing page.
 */
export function SignOutButton({
  label = "Sign out",
  to = "/sign-in",
  className,
}: {
  label?: string;
  to?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/session", { method: "DELETE" });
        router.replace(to);
        router.refresh();
      }}
      className={cn("mt-2 underline underline-offset-2 hover:text-white", className)}
    >
      {busy ? "Leaving…" : label}
    </button>
  );
}
