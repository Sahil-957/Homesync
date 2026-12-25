import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "../auth-forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (token) return <ResetPasswordForm token={token} />;
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">This link has expired</h1>
      <p className="mt-1 text-sm text-muted-foreground">Reset links work once, for one hour.</p>
      <Link href="/forgot-password" className="mt-6 inline-block text-sm text-primary hover:underline">
        Send a new link
      </Link>
    </div>
  );
}
