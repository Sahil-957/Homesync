import "server-only";
// Version 4 has named exports only, though its published types still show a default one.
import { sendNotification } from "web-push";
import { z } from "zod";
import { zText } from "@/lib/validation";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { env, features } from "@/server/env";

// The server posts to this address, so only the browsers' own push services are accepted.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

export const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/, hostname: PUSH_HOSTS, error: "This browser’s push service is not supported" }).max(1000),
  keys: z.object({ p256dh: zText("a key", 200), auth: zText("a key", 100) }),
  userAgent: z.string().max(300).optional(),
});

export async function saveSubscription(ctx: Ctx, input: z.output<typeof subscriptionSchema>): Promise<void> {
  const data = { memberId: ctx.memberId, ...input.keys, userAgent: input.userAgent };
  await db.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    update: data,
    create: { endpoint: input.endpoint, ...data },
  });
}

export async function removeSubscription(ctx: Ctx, endpoint: string): Promise<void> {
  await db.pushSubscription.deleteMany({ where: { endpoint, memberId: ctx.memberId } });
}

/**
 * Sends notifications that have not been pushed yet. Rows are claimed first, so
 * overlapping calls cannot deliver the same one twice.
 */
export async function flushPush(householdId: string): Promise<void> {
  if (!features.push) return;
  try {
    const claimed = await db.notification.updateManyAndReturn({
      where: { householdId, pushedAt: null, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
      data: { pushedAt: new Date() },
    });
    if (claimed.length === 0) return;
    const subscriptions = await db.pushSubscription.findMany({
      where: { memberId: { in: [...new Set(claimed.map((n) => n.memberId))] } },
    });
    await Promise.all(
      claimed.flatMap((n) =>
        subscriptions
          .filter((s) => s.memberId === n.memberId)
          .map((s) => deliver(s, JSON.stringify({ title: n.title, body: n.body, href: n.href ?? "/", tag: n.dedupeKey }))),
      ),
    );
  } catch (error) {
    console.error("Push delivery failed", error);
  }
}

async function deliver(s: { id: string; endpoint: string; p256dh: string; auth: string }, payload: string) {
  try {
    const vapidDetails = { subject: env.VAPID_SUBJECT!, publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY! };
    await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails, TTL: 86_400, timeout: 10_000 });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    // The browser dropped this subscription, so stop sending to it.
    if (status === 404 || status === 410) await db.pushSubscription.deleteMany({ where: { id: s.id } });
    else console.warn("A push message was not delivered", status ?? error);
  }
}
