import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { runAutomation } from "@/server/services/notifications";
import { flushPush } from "@/server/services/push";

export const maxDuration = 60;

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Daily job: creates bills and reminders. Vercel Cron sends the secret as a bearer token. */
export async function GET(request: Request) {
  const given = request.headers.get("authorization") ?? "";
  if (!env.CRON_SECRET || !timingSafeEqual(digest(given), digest(`Bearer ${env.CRON_SECRET}`))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const households = await db.household.findMany({ select: { id: true } });
  let failed = 0;
  for (const { id } of households) {
    try {
      await runAutomation(id);
      await flushPush(id);
    } catch (error) {
      failed += 1;
      console.error(`Daily automation failed for household ${id}`, error);
    }
  }
  return Response.json({ households: households.length, failed }, { status: failed ? 500 : 200 });
}
