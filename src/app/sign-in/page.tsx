import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignInForm } from "@/components/auth/sign-in-form";
import { guestAccessEnabled } from "@/server/auth/guest";
import { getSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const GUEST_MESSAGE: Record<string, string> = {
  unavailable: "Guest exploration is not available on this deployment.",
  busy: "Too many guest sessions were started from this network recently. Try again later.",
  "members-only": "That part of LASTMILE is for signed-in healthcare staff only.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ guest?: string }>;
}) {
  const { guest } = await searchParams;
  const { actor } = await getSession();
  if (actor && !actor.guest) redirect("/");
  const exploreOpen = guestAccessEnabled();
  return (
    <AuthFrame title="Sign in">
      {guest && GUEST_MESSAGE[guest] ? (
        <p role="status" className="mb-3 rounded-control border border-line bg-ivory p-2 text-sm">
          {GUEST_MESSAGE[guest]}
        </p>
      ) : null}
      <SignInForm />
      {exploreOpen ? (
        <form
          action="/api/guest"
          method="post"
          className="mt-5 rounded-panel border border-forest-100 bg-forest-100/40 p-4"
        >
          <h2 className="font-display text-base font-semibold text-forest-900">New to LASTMILE?</h2>
          <p className="mt-1 text-xs text-slate-600">
            Explore a simulated district network without an account: forecasts, transfer plans,
            expiry rescue, procurement, and scenarios. Read only, nothing is saved, and the session
            ends after two hours.
          </p>
          <button
            type="submit"
            className="mt-3 w-full rounded-control border border-forest-900 bg-white px-4 py-2 text-sm font-semibold text-forest-900 hover:bg-forest-100"
          >
            Explore LASTMILE
          </button>
        </form>
      ) : null}
      <div className="mt-5 space-y-2 border-t border-line pt-4 text-xs text-slate-600">
        <p>
          <span className="font-semibold text-forest-900">Access is by invitation.</span> An
          administrator invites you by email with a role at a facility or across the network. Open
          the invitation link, then sign in with that email address.
        </p>
        <p>
          <span className="font-semibold text-forest-900">Two workspaces.</span> The operational
          workspace holds your network&apos;s real records. The exploration workspace holds a
          simulated network for learning and testing, kept fully separate.
        </p>
      </div>
    </AuthFrame>
  );
}
