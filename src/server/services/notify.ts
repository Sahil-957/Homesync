import "server-only";
import type { NotificationType } from "@/generated/prisma/enums";
import type { Tx } from "@/server/db";

export type NotificationInput = {
  type: NotificationType;
  title: string;
  body: string;
  href?: string;
  /** The same key never notifies a member twice. */
  dedupeKey: string;
  exceptMemberId?: string;
};

/** Creates one notification per active member. Push delivery happens after commit. */
export async function notify(tx: Tx, householdId: string, input: NotificationInput): Promise<void> {
  const { exceptMemberId, ...data } = input;
  const members = await tx.householdMember.findMany({
    where: { householdId, active: true, ...(exceptMemberId && { id: { not: exceptMemberId } }) },
    select: { id: true },
  });
  await tx.notification.createMany({
    data: members.map((m) => ({ ...data, householdId, memberId: m.id })),
    skipDuplicates: true,
  });
}
