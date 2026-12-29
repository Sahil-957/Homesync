import "server-only";
import { z } from "zod";
import { CHORE_FREQUENCIES } from "@/lib/constants";
import { addDays, formatDate, toDbDate, todayISO, toISO } from "@/lib/dates";
import { zBool, zDate, zEnum, zId, zOptId, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { nextDueAfter } from "@/server/domain/chores";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, memberName } from "@/server/guards";

export const choreSchema = z.object({
  title: zText("what needs doing", 80),
  notes: zOptText(300),
  frequency: zEnum(CHORE_FREQUENCIES),
  nextDue: zDate,
  assignedToId: zOptId,
  takeTurns: zBool,
});

export async function saveChore(ctx: Ctx, id: string | undefined, input: z.output<typeof choreSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    await assertMembers(tx, ctx, [input.assignedToId]);
    const data = { ...input, notes: input.notes ?? null, assignedToId: input.assignedToId ?? null, nextDue: toDbDate(input.nextDue), active: true };
    let choreId = id;
    if (choreId) {
      const updated = await tx.chore.updateMany({ where: { id: choreId, householdId: ctx.householdId }, data });
      if (!updated.count) throw notFound("That chore");
    } else {
      choreId = (await tx.chore.create({ data: { householdId: ctx.householdId, ...data } })).id;
    }
    await audit(tx, ctx, { action: id ? "chore.updated" : "chore.created", entityType: "Chore", entityId: choreId, summary: `${id ? "Updated" : "Added"} the chore “${input.title}”` });
    return { id: choreId };
  });
}

export async function deleteChore(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const chore = await lockChore(tx, ctx, id);
    await tx.chore.delete({ where: { id } });
    await audit(tx, ctx, { action: "chore.deleted", entityType: "Chore", entityId: id, summary: `Removed the chore “${chore.title}”` });
  });
}

async function lockChore(tx: Tx, ctx: Ctx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Chore" WHERE "id" = ${id}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
  const chore = await tx.chore.findFirst({ where: { id, householdId: ctx.householdId } });
  if (!chore) throw notFound("That chore");
  return chore;
}

export const choreDoneSchema = z.object({ id: zId, due: zDate, doneById: zOptId });

/** Ticks a chore off, sets when it is next due and passes the turn on. */
export async function completeChore(ctx: Ctx, input: z.output<typeof choreDoneSchema>, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const chore = await lockChore(tx, ctx, input.id);
    // The other person, or a second tap, got there first.
    if (!chore.active || toISO(chore.nextDue) !== input.due) throw new DomainError("ALREADY_DONE", `“${chore.title}” is already marked as done.`);
    const doneById = input.doneById ?? ctx.memberId;
    await assertMembers(tx, ctx, [doneById]);
    const next = nextDueAfter(chore.frequency, input.due, today);
    let assignedToId = chore.assignedToId;
    if (chore.takeTurns) {
      const members = await tx.householdMember.findMany({ where: { householdId: ctx.householdId, active: true }, select: { id: true }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] });
      // Whoever did it goes to the back of the queue, even when it was not their turn.
      assignedToId = members[(members.findIndex((m) => m.id === doneById) + 1) % members.length].id;
    }
    await tx.choreLog.create({ data: { householdId: ctx.householdId, choreId: chore.id, doneOn: toDbDate(today), doneById, wasDue: chore.nextDue, wasTurnOfId: chore.assignedToId } });
    await tx.chore.update({ where: { id: chore.id }, data: next ? { nextDue: toDbDate(next), assignedToId } : { active: false } });
    const helper = doneById === ctx.memberId ? "" : ` for ${await memberName(tx, doneById)}`;
    await audit(tx, ctx, { action: "chore.done", entityType: "Chore", entityId: chore.id, summary: `Marked “${chore.title}” as done${helper}${next ? `. Next due ${formatDate(next)}` : ""}` });
  });
}

/** Takes back the last tick, putting the date and turn where they were. */
export async function undoChore(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const chore = await lockChore(tx, ctx, id);
    const log = await tx.choreLog.findFirst({ where: { choreId: id }, orderBy: { createdAt: "desc" } });
    if (!log) throw new DomainError("NOT_DONE", "This chore has not been done yet.");
    await tx.choreLog.delete({ where: { id: log.id } });
    await tx.chore.update({ where: { id }, data: { nextDue: log.wasDue, assignedToId: log.wasTurnOfId, active: true } });
    await audit(tx, ctx, { action: "chore.undone", entityType: "Chore", entityId: id, summary: `Took back “${chore.title}” being done` });
  });
}

// ── Reads ──

export async function listChores(ctx: Ctx, today = todayISO()) {
  const rows = await db.chore.findMany({
    where: { householdId: ctx.householdId, active: true },
    include: { assignedTo: { select: { id: true, displayName: true } }, logs: { orderBy: { createdAt: "desc" }, take: 1, include: { doneBy: { select: { displayName: true } } } } },
    orderBy: [{ nextDue: "asc" }, { title: "asc" }],
  });
  return rows.map((c) => {
    const nextDue = toISO(c.nextDue);
    return {
      id: c.id,
      title: c.title,
      notes: c.notes,
      frequency: c.frequency,
      nextDue,
      due: nextDue <= today,
      takeTurns: c.takeTurns,
      assignedTo: c.assignedTo ? { id: c.assignedTo.id, name: c.assignedTo.displayName } : null,
      last: c.logs[0] ? { date: toISO(c.logs[0].doneOn), by: c.logs[0].doneBy.displayName } : null,
    };
  });
}
export type ChoreDTO = Awaited<ReturnType<typeof listChores>>[number];

/** The last month of ticks, and how many each person did. */
export async function choreHistory(ctx: Ctx, today = todayISO()) {
  const rows = await db.choreLog.findMany({
    where: { householdId: ctx.householdId, doneOn: { gte: toDbDate(addDays(today, -30)) } },
    include: { chore: { select: { title: true } }, doneBy: { select: { id: true, displayName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.doneById, (counts.get(r.doneById) ?? 0) + 1);
  const latest = new Set<string>();
  return {
    counts,
    recent: rows.slice(0, 12).map((r) => {
      // Only a chore's newest tick can be taken back.
      const canUndo = !latest.has(r.choreId);
      latest.add(r.choreId);
      return { id: r.id, choreId: r.choreId, title: r.chore.title, date: toISO(r.doneOn), byId: r.doneBy.id, by: r.doneBy.displayName, canUndo };
    }),
  };
}
