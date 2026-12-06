import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignInForm } from "@/components/auth/sign-in-form";
import { getSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function SignInPage() {
  const { actor } = await getSession();
  if (actor) redirect("/");
  return (
    <AuthFrame title="Sign in">
      <SignInForm />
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
