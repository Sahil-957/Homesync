import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/db";
import type { Ctx } from "@/server/context";

/** Writes the audit entry in the same transaction as the change it describes. */
export async function audit(
  tx: Tx,
  ctx: Pick<Ctx, "householdId"> & { memberId?: string },
  entry: {
    action: string;
    entityType: string;
    entityId?: string;
    summary: string;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await tx.activityLog.create({
    data: {
      householdId: ctx.householdId,
      memberId: ctx.memberId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      summary: entry.summary,
      metadata: entry.metadata,
    },
  });
}
