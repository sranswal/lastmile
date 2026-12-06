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
      <p className="mt-4 text-xs text-slate-600">
        Access is by invitation. Signing in does not grant access to any facility until an
        administrator has added you.
      </p>
    </AuthFrame>
  );
}
