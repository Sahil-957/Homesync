import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";

const INVITE_DAYS = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Returns the raw token once. Only its hash is stored. */
export async function createInvite(ctx: Ctx): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await db.$transaction(async (tx) => {
    // One live link at a time, so an old forwarded message cannot be used later.
    await tx.householdInvite.updateMany({
      where: { householdId: ctx.householdId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const invite = await tx.householdInvite.create({
      data: { householdId: ctx.householdId, tokenHash: hash(token), createdById: ctx.memberId, expiresAt },
    });
    await audit(tx, ctx, {
      action: "invite.created",
      entityType: "Household",
      entityId: invite.id,
      summary: "Created an invite link",
    });
  });
  return { token, expiresAt };
}

export async function findUsableInvite(token: string) {
  return db.householdInvite.findFirst({
    where: { tokenHash: hash(token), acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, householdId: true, role: true, household: { select: { name: true } } },
  });
}
