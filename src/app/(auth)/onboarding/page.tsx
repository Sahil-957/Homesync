import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { INVITE_COOKIE } from "@/server/auth";
import { getPageCtx, getSessionUser } from "@/server/context";
import { findUsableInvite } from "@/server/services/invites";
import { OnboardingForm } from "../auth-forms";

export const metadata: Metadata = { title: "Set up" };

export default async function OnboardingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  const invite = token ? await findUsableInvite(token) : null;
  const ctx = await getPageCtx();
  if (typeof ctx !== "string" && (!invite || ctx.households.some((h) => h.id === invite.householdId))) redirect("/dashboard");
  return <OnboardingForm name={user.name} invitedTo={invite?.household.name} />;
}
