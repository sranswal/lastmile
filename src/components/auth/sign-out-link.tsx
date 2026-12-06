"use client";

import { useRouter } from "next/navigation";

export function SignOutLink() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="mt-4 text-sm font-semibold text-forest-800 underline"
      onClick={async () => {
        await fetch("/api/auth/session", { method: "DELETE" });
        router.replace("/sign-in");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
