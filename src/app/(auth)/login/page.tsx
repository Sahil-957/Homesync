import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/context";
import { features } from "@/server/env";
import { LoginForm } from "../auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getSessionUser()) redirect("/dashboard");
  const { error } = await searchParams;
  return <LoginForm google={features.google} notice={error ? "Google sign-in did not finish. If you are new here, ask a household member for an invite link." : undefined} />;
}
