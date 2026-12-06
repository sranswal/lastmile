import { AuthFrame } from "@/components/auth/auth-frame";
import { SignInForm } from "@/components/auth/sign-in-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Accept invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AuthFrame title="Accept your invitation">
      <p className="mb-4 text-sm text-slate-600">
        Sign in with the email address the invitation was sent to. The invitation can be used once
        and expires after 72 hours.
      </p>
      <SignInForm invitation={token} />
    </AuthFrame>
  );
}
