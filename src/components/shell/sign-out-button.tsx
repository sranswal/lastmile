"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton({ label = "Sign out" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/session", { method: "DELETE" });
        router.replace("/sign-in");
        router.refresh();
      }}
      className="mt-2 underline underline-offset-2 hover:text-white"
    >
      {busy ? "Signing out…" : label}
    </button>
  );
}
