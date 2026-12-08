import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignInForm } from "@/components/auth/sign-in-form";
import { guestAccessEnabled } from "@/server/auth/guest";
import { getSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const GUEST_MESSAGE: Record<string, string> = {
  unavailable: "The read-only demo is not available on this deployment.",
  busy: "Too many demo sessions were started from this network recently. Try again later.",
  "members-only": "That part of LASTMILE is for signed-in healthcare staff only.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ guest?: string }>;
}) {
  const { guest } = await searchParams;
  const { actor } = await getSession();
  if (actor && !actor.guest) redirect("/pulse");
  return (
    <AuthFrame title="Sign in" subtitle="Use your healthcare network account.">
      {guest && GUEST_MESSAGE[guest] ? (
        <p role="status" className="mb-4 rounded-control border border-line bg-surface p-3 text-sm">
          {GUEST_MESSAGE[guest]}
        </p>
      ) : null}
      <SignInForm />
      {guestAccessEnabled() ? (
        <form
          action="/api/guest"
          method="post"
          className="mt-8 border-t border-line pt-4 text-center text-sm text-slate-600"
        >
          Just looking?{" "}
          <button type="submit" className="font-semibold text-forest-800 underline">
            Explore the read-only demo
          </button>
        </form>
      ) : null}
    </AuthFrame>
  );
}
