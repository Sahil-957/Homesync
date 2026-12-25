"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { zId } from "@/lib/validation";
import { defineAction, toFailure } from "@/server/action";
import { INVITE_COOKIE } from "@/server/auth";
import { getPageCtx, getSessionUser, HOUSEHOLD_COOKIE } from "@/server/context";
import { env } from "@/server/env";
import * as households from "@/server/services/households";
import { createInvite } from "@/server/services/invites";
import { markRead } from "@/server/services/notifications";
import * as push from "@/server/services/push";

const byId = z.object({ id: zId });

async function rememberHousehold(id: string) {
  (await cookies()).set(HOUSEHOLD_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.APP_URL.startsWith("https"),
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** These two run before a membership exists, so they check the session themselves. */
export async function createHousehold(form: FormData): Promise<ActionResult> {
  try {
    const user = await getSessionUser();
    if (!user) return { ok: false, code: "UNAUTHENTICATED", error: "Sign in first." };
    const parsed = households.createHouseholdSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error);
    const ctx = await households.createHousehold(user.id, parsed.data);
    await rememberHousehold(ctx.householdId);
  } catch (error) {
    return toFailure(error);
  }
  redirect("/dashboard");
}

export async function acceptInvite(form: FormData): Promise<ActionResult> {
  try {
    const user = await getSessionUser();
    if (!user) return { ok: false, code: "UNAUTHENTICATED", error: "Sign in first." };
    const parsed = households.updateProfileSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return invalid(parsed.error);
    const jar = await cookies();
    const ctx = await households.acceptInvite(user.id, jar.get(INVITE_COOKIE)?.value ?? "", parsed.data.displayName);
    jar.delete(INVITE_COOKIE);
    await rememberHousehold(ctx.householdId);
  } catch (error) {
    return toFailure(error);
  }
  redirect("/dashboard");
}

function invalid(error: z.ZodError): ActionResult<never> {
  const fieldErrors = Object.fromEntries(error.issues.map((i) => [String(i.path[0]), i.message]));
  return { ok: false, code: "VALIDATION", error: error.issues[0].message, fieldErrors };
}

export async function switchHousehold(id: string): Promise<void> {
  const ctx = await getPageCtx();
  if (typeof ctx === "string" || !ctx.households.some((h) => h.id === id)) return;
  await rememberHousehold(id);
  redirect("/dashboard");
}

export const updateHousehold = defineAction(households.updateHouseholdSchema, households.updateHousehold, { adminOnly: true });
export const updateProfile = defineAction(households.updateProfileSchema, households.updateProfile);
export const createInviteLink = defineAction(
  z.object({}),
  async (ctx) => {
    const { token, expiresAt } = await createInvite(ctx);
    return { url: `${env.APP_URL}/join/${token}`, expiresAt: expiresAt.toISOString() };
  },
  { adminOnly: true, revalidate: false },
);

export const saveCategory = defineAction(households.saveCategorySchema, households.saveCategory, { adminOnly: true });
export const setCategoryActive = defineAction(
  byId.extend({ active: z.boolean() }),
  (ctx, { id, active }) => households.setCategoryActive(ctx, id, active),
  { adminOnly: true },
);
export const createLocation = defineAction(households.createLocationSchema, async (ctx, input) => {
  await households.createLocation(ctx, input);
});
export const deleteLocation = defineAction(byId, (ctx, { id }) => households.deleteLocation(ctx, id), { adminOnly: true });

export const markNotificationsRead = defineAction(z.object({ id: zId.optional() }), (ctx, { id }) => markRead(ctx, id));
export const savePushSubscription = defineAction(push.subscriptionSchema, push.saveSubscription, { revalidate: false });
export const removePushSubscription = defineAction(
  z.object({ endpoint: z.string().max(1000) }),
  (ctx, { endpoint }) => push.removeSubscription(ctx, endpoint),
  { revalidate: false },
);
