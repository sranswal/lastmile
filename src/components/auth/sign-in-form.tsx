"use client";

import { FirebaseError } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
  type UserCredential,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clientAuth } from "@/lib/firebase-client";

/*
 * Sign-in, account creation, email verification, and password reset, all through Firebase
 * Authentication. LASTMILE stores no passwords. A Firebase account alone grants nothing: the
 * server creates a session only for a verified email, and access needs an invitation or an
 * approved request.
 */

const MESSAGES: Record<string, string> = {
  "auth/invalid-credential": "The email or password is incorrect.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/user-disabled": "This account is disabled.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
  "auth/popup-blocked": "The browser blocked the Google sign-in window. Allow pop-ups and retry.",
  "auth/email-already-in-use":
    "An account already exists for this email. Sign in, or reset the password.",
  "auth/weak-password": "Choose a stronger password (at least 8 characters).",
  "auth/password-does-not-meet-requirements":
    "The password does not meet this project's password requirements.",
  "auth/network-request-failed": "The network request failed. Check your connection and retry.",
  "auth/operation-not-allowed": "This sign-in method is not enabled for this deployment.",
  "auth/missing-password": "Enter your password.",
};

const RESEND_COOLDOWN_S = 60;
type Mode = "signin" | "create" | "reset";

const input = "mt-1 w-full rounded-control border border-line bg-white px-3 py-2";
const primary =
  "w-full rounded-control bg-forest-900 px-4 py-2 font-semibold text-white hover:bg-forest-800 disabled:opacity-60";
const linkButton = "font-semibold text-forest-800 underline";

const message = (e: unknown, fallback: string) =>
  e instanceof FirebaseError ? (MESSAGES[e.code] ?? fallback) : (e as Error).message || fallback;

export function SignInForm({ invitation }: { invitation?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // An unverified account stays signed in to Firebase in this tab only so a link can be resent.
  const [unverified, setUnverified] = useState<User | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Verification and reset links bring the person back to this page (an invitation keeps its link).
  const continueUrl = () => ({ url: window.location.href.split("#")[0]! });

  async function finish(cred: UserCredential) {
    if (!cred.user.emailVerified) {
      setUnverified(cred.user);
      setNotice(null);
      return;
    }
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

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!unverified || cooldown > 0) return;
    await run(async () => {
      await sendEmailVerification(unverified, continueUrl());
      setCooldown(RESEND_COOLDOWN_S);
      setNotice(`We sent a new verification link to ${unverified.email}.`);
    }, "The verification email could not be sent.");
  }

  async function leaveUnverified() {
    await signOut(await clientAuth());
    setUnverified(null);
    setNotice(null);
    setMode("signin");
  }

  const errorBox = error ? (
    <p
      role="alert"
      className="rounded-control border border-critical/40 bg-critical-bg p-2 text-sm text-critical"
    >
      {error}
    </p>
  ) : null;
  const noticeBox = notice ? (
    <p role="status" className="rounded-control border border-line bg-healthy-bg p-2 text-sm">
      {notice}
    </p>
  ) : null;

  if (unverified) {
    return (
      <div className="space-y-3 text-sm">
        <h2 className="font-display text-base font-semibold text-forest-900">
          Verify your email address
        </h2>
        <p className="text-slate-600">
          Open the verification link sent to{" "}
          <span className="font-semibold text-ink">{unverified.email}</span>, then sign in again.
          LASTMILE only accepts verified email addresses.
        </p>
        {noticeBox}
        {errorBox}
        <button
          type="button"
          onClick={() => void resend()}
          disabled={busy || cooldown > 0}
          className={primary}
        >
          {cooldown > 0 ? `Resend available in ${cooldown} s` : "Resend verification email"}
        </button>
        <button type="button" onClick={() => void leaveUnverified()} className={linkButton}>
          I have verified it: sign in again
        </button>
      </div>
    );
  }

  if (mode === "reset") {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            try {
              await sendPasswordResetEmail(await clientAuth(), email.trim(), continueUrl());
            } catch (err) {
              // The outcome must not reveal whether an account exists for this address.
              if (!(err instanceof FirebaseError) || err.code !== "auth/user-not-found") throw err;
            }
            setNotice(
              "If an account exists for this email, a password reset link is on its way. Check your inbox.",
            );
          }, "The reset email could not be sent.");
        }}
      >
        <p className="text-sm text-slate-600">
          Enter your email address and we will send a link to choose a new password.
        </p>
        <label className="block text-sm">
          <span className="font-semibold">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={input}
          />
        </label>
        {noticeBox}
        {errorBox}
        <button type="submit" disabled={busy} className={primary}>
          {busy ? "Sending…" : "Send reset link"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setNotice(null);
            setError(null);
          }}
          className={`${linkButton} text-sm`}
        >
          Back to sign in
        </button>
      </form>
    );
  }

  const creating = mode === "create";
  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (creating) {
            if (password.length < 8) {
              setError("Choose a password of at least 8 characters.");
              return;
            }
            void run(async () => {
              const cred = await createUserWithEmailAndPassword(
                await clientAuth(),
                email.trim(),
                password,
              );
              if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
              await sendEmailVerification(cred.user, continueUrl());
              setCooldown(RESEND_COOLDOWN_S);
              setUnverified(cred.user);
              setNotice(`Account created. We sent a verification link to ${cred.user.email}.`);
            }, "The account could not be created.");
          } else {
            void run(
              async () =>
                finish(
                  await signInWithEmailAndPassword(await clientAuth(), email.trim(), password),
                ),
              "Sign-in failed.",
            );
          }
        }}
      >
        {creating ? (
          <label className="block text-sm">
            <span className="font-semibold">Your name</span>
            <input
              autoComplete="name"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={input}
            />
          </label>
        ) : null}
        <label className="block text-sm">
          <span className="font-semibold">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={input}
          />
        </label>
        <label className="block text-sm">
          <span className="font-semibold">Password</span>
          <input
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            required
            minLength={creating ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={input}
          />
        </label>
        {creating ? (
          <p className="text-xs text-slate-600">
            At least 8 characters. Creating an account does not give access to any records: you then
            accept an invitation or request access.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMode("reset");
              setError(null);
            }}
            className="text-xs font-semibold text-forest-800 underline"
          >
            Forgot password?
          </button>
        )}
        {errorBox}
        <button type="submit" disabled={busy} className={primary}>
          {busy
            ? creating
              ? "Creating account…"
              : "Signing in…"
            : creating
              ? "Create account"
              : "Sign in"}
        </button>
      </form>
      <div className="flex items-center gap-3 text-xs text-slate-600">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(
            async () => finish(await signInWithPopup(await clientAuth(), new GoogleAuthProvider())),
            "Sign-in failed.",
          )
        }
        className="w-full rounded-control border border-forest-900 bg-white px-4 py-2 font-semibold text-forest-900 hover:bg-forest-100 disabled:opacity-60"
      >
        Continue with Google
      </button>
      <p className="text-center text-sm text-slate-600">
        {creating ? "Already have an account? " : "New to LASTMILE? "}
        <button
          type="button"
          onClick={() => {
            setMode(creating ? "signin" : "create");
            setError(null);
          }}
          className={linkButton}
        >
          {creating ? "Sign in" : "Create an account"}
        </button>
      </p>
    </div>
  );
}
