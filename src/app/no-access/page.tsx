import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth/auth-frame";
import { SignOutLink } from "@/components/auth/sign-out-link";
import { getSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "No access" };

export default async function NoAccessPage() {
  const { user, actor } = await getSession();
  if (!user) redirect("/sign-in");
  if (actor) redirect("/");
  return (
    <AuthFrame title="No access yet">
      <p className="text-sm text-slate-600">
        {user.status !== "active"
          ? "This account is disabled. Contact your network administrator."
          : `You are signed in as ${user.email}, but you have not been given access to any facility. Ask an administrator to invite you.`}
      </p>
      <SignOutLink />
    </AuthFrame>
  );
}
