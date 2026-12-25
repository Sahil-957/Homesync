import "server-only";
import { z } from "zod";
import { toDbDate, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zBool, zDate, zId, zIdempotencyKey, zOptText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { computeBalances, suggestTransfers } from "@/server/domain/balances";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, memberName } from "@/server/guards";
import { idempotent, zPaymentMethod } from "@/server/services/expenses";
import { lockHousehold } from "@/server/services/households";
import { notify } from "@/server/services/notify";

/** Balances from every recorded expense and settlement, ignoring voided ones. */
export async function getBalances(ctx: Ctx, client: Tx = db) {
  const { householdId } = ctx;
  const [members, paid, shares, sent, received] = await Promise.all([
    client.householdMember.findMany({
      where: { householdId },
      select: { id: true, displayName: true },
      orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
    }),
    client.expense.groupBy({ by: ["paidById"], where: { householdId, voidedAt: null }, _sum: { amount: true } }),
    client.expenseSplit.groupBy({
      by: ["memberId"],
      where: { expense: { householdId, voidedAt: null } },
      _sum: { amount: true },
    }),
    client.settlement.groupBy({ by: ["fromMemberId"], where: { householdId, voidedAt: null }, _sum: { amount: true } }),
    client.settlement.groupBy({ by: ["toMemberId"], where: { householdId, voidedAt: null }, _sum: { amount: true } }),
  ]);

  const names = new Map(members.map((m) => [m.id, m.displayName]));
  const balances = computeBalances({
    memberIds: members.map((m) => m.id),
    paid: new Map(paid.map((r) => [r.paidById, toPaise(r._sum.amount)])),
    shares: new Map(shares.map((r) => [r.memberId, toPaise(r._sum.amount)])),
    sent: new Map(sent.map((r) => [r.fromMemberId, toPaise(r._sum.amount)])),
    received: new Map(received.map((r) => [r.toMemberId, toPaise(r._sum.amount)])),
  });
  return {
    members: balances.map((b) => ({ ...b, name: names.get(b.memberId)! })),
    transfers: suggestTransfers(balances).map((t) => ({
      ...t,
      fromName: names.get(t.fromId)!,
      toName: names.get(t.toId)!,
    })),
  };
}
export type Balances = Awaited<ReturnType<typeof getBalances>>;

export const settlementSchema = z
  .object({
    fromId: zId,
    toId: zId,
    amount: zAmount,
    date: zDate,
    paymentMethod: zPaymentMethod,
    reference: zOptText(80),
    notes: zOptText(500),
    allowExcess: zBool,
    idempotencyKey: zIdempotencyKey,
  })
  .refine((v) => v.fromId !== v.toId, { path: ["toId"], message: "Choose two different people." });

export async function createSettlement(ctx: Ctx, input: z.output<typeof settlementSchema>): Promise<{ id: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () =>
      idempotencyKey
        ? db.settlement.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true } })
        : null,
    () =>
      transaction(async (tx) => {
        await lockHousehold(tx, ctx);
        await assertMembers(tx, ctx, [input.fromId, input.toId]);
        const { transfers } = await getBalances(ctx, tx);
        const owed = transfers.find((t) => t.fromId === input.fromId && t.toId === input.toId)?.amount ?? 0;
        const [from, to] = [await memberName(tx, input.fromId), await memberName(tx, input.toId)];
        if (input.amount > owed && !input.allowExcess) {
          throw new DomainError(
            "OVER_SETTLEMENT",
            owed === 0
              ? `${from} does not currently owe ${to} anything. Recording this means ${to} will owe ${from} ${formatPaise(input.amount)}.`
              : `${from} owes ${to} ${formatPaise(owed)}. Recording ${formatPaise(input.amount)} means ${to} will owe ${from} the extra ${formatPaise(input.amount - owed)}.`,
          );
        }
        const settlement = await tx.settlement.create({
          data: {
            householdId: ctx.householdId,
            fromMemberId: input.fromId,
            toMemberId: input.toId,
            amount: fromPaise(input.amount),
            settledOn: toDbDate(input.date),
            paymentMethod: input.paymentMethod,
            reference: input.reference,
            notes: input.notes,
            createdById: ctx.memberId,
            idempotencyKey,
          },
          select: { id: true },
        });
        const summary = `${from} paid ${to} ${formatPaise(input.amount)}`;
        await audit(tx, ctx, {
          action: "settlement.created",
          entityType: "Settlement",
          entityId: settlement.id,
          summary: `Recorded a settlement: ${summary}`,
        });
        await notify(tx, ctx.householdId, {
          type: "SETTLEMENT",
          title: "Settlement recorded",
          body: summary,
          href: "/settlements",
          dedupeKey: `settlement:${settlement.id}`,
          exceptMemberId: ctx.memberId,
        });
        return settlement;
      }),
  );
}

export async function voidSettlement(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const settlement = await tx.settlement.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!settlement) throw notFound("That settlement");
    if (settlement.voidedAt) return;
    await tx.settlement.update({ where: { id }, data: { voidedAt: new Date() } });
    await audit(tx, ctx, {
      action: "settlement.voided",
      entityType: "Settlement",
      entityId: id,
      summary: `Removed a settlement of ${formatPaise(toPaise(settlement.amount))}`,
    });
  });
}

export async function listSettlements(ctx: Ctx) {
  const rows = await db.settlement.findMany({
    where: { householdId: ctx.householdId },
    include: { fromMember: { select: { displayName: true } }, toMember: { select: { displayName: true } } },
    orderBy: [{ settledOn: "desc" }, { createdAt: "desc" }],
    take: 200,
  });
  return rows.map((r) => ({
    id: r.id,
    from: r.fromMember.displayName,
    to: r.toMember.displayName,
    amount: toPaise(r.amount),
    date: toISO(r.settledOn),
    paymentMethod: r.paymentMethod,
    reference: r.reference,
    notes: r.notes,
    voided: Boolean(r.voidedAt),
  }));
}
