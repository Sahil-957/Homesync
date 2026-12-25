import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { canSignUp, INVITE_COOKIE } from "@/server/auth";
import { getSessionUser } from "@/server/context";
import { features } from "@/server/env";
import { findUsableInvite } from "@/server/services/invites";
import { RegisterForm } from "../auth-forms";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage() {
  if (await getSessionUser()) redirect("/dashboard");
  if (!(await canSignUp())) {
    return (
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Sign-up is by invitation</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ask a household member to open Settings and send you an invite link. If you already opened one, it may have expired.
        </p>
        <Link href="/login" className="mt-6 inline-block text-sm text-primary hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  const invite = token ? await findUsableInvite(token) : null;
  return <RegisterForm google={features.google} invitedTo={invite?.household.name} />;
}
