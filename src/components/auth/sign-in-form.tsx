"use client";

import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type UserCredential,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { clientAuth } from "@/lib/firebase-client";

const MESSAGES: Record<string, string> = {
  "auth/invalid-credential": "The email or password is incorrect.",
  "auth/user-disabled": "This account is disabled.",
  "auth/too-many-requests": "Too many attempts. Wait a moment and try again.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
};

export function SignInForm({ invitation }: { invitation?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function finish(cred: UserCredential) {
    const idToken = await cred.user.getIdToken(true);
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken, invitation }),
    });
    // The browser keeps no Firebase session; the server cookie is the only session.
    await signOut(await clientAuth());
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? "Sign-in failed");
    }
    router.replace("/");
    router.refresh();
  }

  async function run(fn: () => Promise<UserCredential>) {
    setBusy(true);
    setError(null);
    try {
      await finish(await fn());
    } catch (e) {
      setError(
        e instanceof FirebaseError ? (MESSAGES[e.code] ?? "Sign-in failed.") : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () =>
            signInWithEmailAndPassword(await clientAuth(), email.trim(), password),
          );
        }}
      >
        <label className="block text-sm">
          <span className="font-semibold">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-control border border-line bg-white px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          <span className="font-semibold">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-control border border-line bg-white px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="flex items-center gap-3 text-xs text-slate-600">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => signInWithPopup(await clientAuth(), new GoogleAuthProvider()))
        }
        className="w-full rounded-control border border-forest-900 bg-white px-4 py-2 font-semibold text-forest-900 hover:bg-forest-100 disabled:opacity-60"
      >
        Continue with Google
      </button>
      {error ? (
        <p
          role="alert"
          className="rounded-control border border-critical/40 bg-critical-bg p-2 text-sm text-critical"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
