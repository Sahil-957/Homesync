import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { db } from "@/server/db";

/** Who is acting, and on which household. Services accept nothing else as proof of access. */
export type Ctx = {
  householdId: string;
  memberId: string;
  role: "ADMIN" | "MEMBER";
};

export type MemberOption = { id: string; name: string; active: boolean };

export type PageCtx = Ctx & {
  user: { id: string; name: string; email: string };
  household: { id: string; name: string };
  households: { id: string; name: string }[];
  members: MemberOption[];
};

export const HOUSEHOLD_COOKIE = "homesync.household";

export const getSessionUser = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? { id: session.user.id, name: session.user.name, email: session.user.email } : null;
});

/**
 * Resolves the signed-in user's household from their memberships in the database.
 * The cookie only picks between households they already belong to.
 */
export const getPageCtx = cache(async (): Promise<PageCtx | "signed-out" | "no-household"> => {
  const user = await getSessionUser();
  if (!user) return "signed-out";

  const memberships = await db.householdMember.findMany({
    where: { userId: user.id, active: true },
    select: { id: true, role: true, householdId: true, household: { select: { id: true, name: true } } },
    orderBy: { joinedAt: "asc" },
  });
  if (memberships.length === 0) return "no-household";

  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  const current = memberships.find((m) => m.householdId === preferred) ?? memberships[0];
  const members = await db.householdMember.findMany({
    where: { householdId: current.householdId },
    select: { id: true, displayName: true, active: true },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
  });

  return {
    householdId: current.householdId,
    memberId: current.id,
    role: current.role,
    user,
    household: current.household,
    households: memberships.map((m) => m.household),
    members: members.map((m) => ({ id: m.id, name: m.displayName, active: m.active })),
  };
});

/** For pages: sends people who cannot continue to the right place. */
export async function requirePageCtx(): Promise<PageCtx> {
  const ctx = await getPageCtx();
  if (ctx === "signed-out") redirect("/login");
  if (ctx === "no-household") redirect("/onboarding");
  return ctx;
}
