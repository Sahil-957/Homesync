import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { MAINTENANCE_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import { todayISO, toDbDate, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zDate, zEnum, zId, zIdempotencyKey, zMoney, zOptId, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { notFound } from "@/server/errors";
import { assertMembers, systemCategoryId } from "@/server/guards";
import { idempotent, insertExpense, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";

export const taskSchema = z.object({
  title: zText("a title"),
  description: zOptText(2000),
  category: zEnum(MAINTENANCE_CATEGORIES),
  priority: zEnum(TASK_PRIORITIES),
  status: zEnum(TASK_STATUSES).default("PENDING"),
  expectedDate: zDate.optional(),
  assignedToId: zOptId,
  assetId: zOptId,
  vendor: zOptText(80),
  vendorContact: zOptText(40),
  estimatedCost: zMoney.optional(),
});

export async function saveTask(ctx: Ctx, id: string | undefined, input: z.output<typeof taskSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    await assertMembers(tx, ctx, [input.assignedToId]);
    if (input.assetId && !(await tx.asset.count({ where: { id: input.assetId, householdId: ctx.householdId } }))) throw notFound("That appliance");
    const current = id ? await tx.maintenanceTask.findFirst({ where: { id, householdId: ctx.householdId } }) : null;
    if (id && !current) throw notFound("That task");
    const data = {
      title: input.title,
      description: input.description ?? null,
      category: input.category,
      priority: input.priority,
      status: input.status,
      expectedDate: input.expectedDate ? toDbDate(input.expectedDate) : null,
      completedDate: input.status === "COMPLETED" ? (current?.completedDate ?? toDbDate(todayISO())) : null,
      assignedToId: input.assignedToId ?? null,
      assetId: input.assetId ?? null,
      vendor: input.vendor ?? null,
      vendorContact: input.vendorContact ?? null,
      estimatedCost: input.estimatedCost !== undefined ? fromPaise(input.estimatedCost) : null,
    };
    const task = current
      ? await tx.maintenanceTask.update({ where: { id: current.id }, data, select: { id: true } })
      : await tx.maintenanceTask.create({
          data: { householdId: ctx.householdId, createdById: ctx.memberId, ...data },
          select: { id: true },
        });
    await audit(tx, ctx, {
      action: id ? "task.updated" : "task.created",
      entityType: "MaintenanceTask",
      entityId: task.id,
      summary: `${id ? "Updated" : "Added"} the maintenance task “${input.title}”`,
    });
    return task;
  });
}

export async function setTaskStatus(ctx: Ctx, id: string, status: keyof typeof TASK_STATUSES): Promise<void> {
  await transaction(async (tx) => {
    const task = await tx.maintenanceTask.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!task) throw notFound("That task");
    await tx.maintenanceTask.update({
      where: { id },
      data: { status, completedDate: status === "COMPLETED" ? toDbDate(todayISO()) : null },
    });
    await audit(tx, ctx, {
      action: "task.status_changed",
      entityType: "MaintenanceTask",
      entityId: id,
      summary: `Marked “${task.title}” as ${TASK_STATUSES[status].toLowerCase()}`,
      metadata: { before: task.status },
    });
  });
}

export const taskCostSchema = z.object({
  taskId: zId,
  amount: zAmount,
  date: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  notes: zOptText(300),
  split: zSplit,
  idempotencyKey: zIdempotencyKey,
});

/** Records money spent on a task, with one linked expense. */
export async function addTaskCost(ctx: Ctx, input: z.output<typeof taskCostSchema>): Promise<{ id: string; expenseId: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () =>
      idempotencyKey
        ? db.maintenanceExpense.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true, expenseId: true } })
        : null,
    () =>
      transaction(async (tx) => {
        const task = await tx.maintenanceTask.findFirst({ where: { id: input.taskId, householdId: ctx.householdId } });
        if (!task) throw notFound("That task");
        await assertMembers(tx, ctx, [input.paidById]);
        const expenseId = await insertExpense(tx, ctx, {
          title: task.title,
          amount: input.amount,
          categoryId: await systemCategoryId(tx, ctx, "EXPENSE", "MAINTENANCE"),
          date: input.date,
          paidById: input.paidById,
          paymentMethod: input.paymentMethod,
          description: input.notes,
          split: input.split,
          source: "MAINTENANCE",
        });
        const cost = await tx.maintenanceExpense.create({
          data: {
            householdId: ctx.householdId,
            taskId: task.id,
            amount: fromPaise(input.amount),
            paidOn: toDbDate(input.date),
            paidById: input.paidById,
            paymentMethod: input.paymentMethod,
            notes: input.notes,
            expenseId,
            idempotencyKey,
          },
          select: { id: true, expenseId: true },
        });
        await audit(tx, ctx, {
          action: "task.cost_added",
          entityType: "MaintenanceTask",
          entityId: task.id,
          summary: `Spent ${formatPaise(input.amount)} on “${task.title}”`,
        });
        return cost;
      }),
  );
}

export async function voidTaskCost(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const cost = await tx.maintenanceExpense.findFirst({ where: { id, householdId: ctx.householdId, voidedAt: null }, include: { task: true } });
    if (!cost) throw notFound("That cost");
    await tx.maintenanceExpense.update({ where: { id }, data: { voidedAt: new Date() } });
    await voidLinkedExpense(tx, ctx, cost.expenseId, "Maintenance cost removed");
    await audit(tx, ctx, {
      action: "task.cost_voided",
      entityType: "MaintenanceTask",
      entityId: cost.taskId,
      summary: `Removed a ${formatPaise(toPaise(cost.amount))} cost from “${cost.task.title}”`,
    });
  });
}

const documentSelect = {
  where: { deletedAt: null },
  select: { id: true, name: true, currentVersion: true, versions: { select: { id: true, version: true } } },
} as const;

type DocumentRow = { id: string; name: string; currentVersion: number; versions: { id: string; version: number }[] };
const toDocuments = (rows: DocumentRow[]) =>
  rows.flatMap((d) => {
    const version = d.versions.find((v) => v.version === d.currentVersion);
    return version ? [{ id: d.id, name: d.name, versionId: version.id }] : [];
  });

const taskInclude = {
  assignedTo: { select: { id: true, displayName: true } },
  createdBy: { select: { displayName: true } },
  asset: { select: { id: true, name: true } },
  costs: { where: { voidedAt: null }, include: { paidBy: { select: { displayName: true } } }, orderBy: { paidOn: "asc" } },
  documents: documentSelect,
} satisfies Prisma.MaintenanceTaskInclude;

export async function listTasks(ctx: Ctx, filters: { open?: boolean } = {}, today = todayISO()) {
  const rows = await db.maintenanceTask.findMany({
    where: { householdId: ctx.householdId, ...(filters.open && { status: { in: ["PENDING", "IN_PROGRESS"] } }) },
    include: taskInclude,
    orderBy: [{ status: "asc" }, { expectedDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: 200,
  });
  return rows.map((t) => {
    const expectedDate = toISO(t.expectedDate);
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      category: t.category,
      priority: t.priority,
      status: t.status,
      createdDate: todayISO(t.createdAt),
      createdBy: t.createdBy.displayName,
      expectedDate,
      completedDate: toISO(t.completedDate),
      overdue: Boolean(expectedDate && expectedDate < today && (t.status === "PENDING" || t.status === "IN_PROGRESS")),
      assignedTo: t.assignedTo ? { id: t.assignedTo.id, name: t.assignedTo.displayName } : null,
      asset: t.asset,
      vendor: t.vendor,
      vendorContact: t.vendorContact,
      estimatedCost: t.estimatedCost ? toPaise(t.estimatedCost) : null,
      actualCost: t.costs.reduce((sum, c) => sum + toPaise(c.amount), 0),
      costs: t.costs.map((c) => ({ id: c.id, amount: toPaise(c.amount), date: toISO(c.paidOn), by: c.paidBy.displayName, notes: c.notes })),
      documents: toDocuments(t.documents),
    };
  });
}
export type TaskDTO = Awaited<ReturnType<typeof listTasks>>[number];

// ── Appliances and assets ──

export const assetSchema = z.object({
  name: zText("a name", 80),
  brand: zOptText(60),
  model: zOptText(60),
  serialNumber: zOptText(60),
  purchaseDate: zDate.optional(),
  purchasePrice: zMoney.optional(),
  warrantyExpiry: zDate.optional(),
  notes: zOptText(),
});

export async function saveAsset(ctx: Ctx, id: string | undefined, input: z.output<typeof assetSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const data = {
      name: input.name,
      brand: input.brand ?? null,
      model: input.model ?? null,
      serialNumber: input.serialNumber ?? null,
      purchaseDate: input.purchaseDate ? toDbDate(input.purchaseDate) : null,
      purchasePrice: input.purchasePrice !== undefined ? fromPaise(input.purchasePrice) : null,
      warrantyExpiry: input.warrantyExpiry ? toDbDate(input.warrantyExpiry) : null,
      notes: input.notes ?? null,
    };
    let assetId = id;
    if (assetId) {
      const updated = await tx.asset.updateMany({ where: { id: assetId, householdId: ctx.householdId }, data });
      if (!updated.count) throw notFound("That appliance");
    } else {
      assetId = (await tx.asset.create({ data: { householdId: ctx.householdId, ...data } })).id;
    }
    await audit(tx, ctx, {
      action: id ? "asset.updated" : "asset.created",
      entityType: "Asset",
      entityId: assetId,
      summary: `${id ? "Updated" : "Added"} the appliance “${input.name}”`,
    });
    return { id: assetId };
  });
}

export async function setAssetActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await transaction(async (tx) => {
    const updated = await tx.asset.updateMany({ where: { id, householdId: ctx.householdId }, data: { active } });
    if (!updated.count) throw notFound("That appliance");
    await audit(tx, ctx, {
      action: active ? "asset.restored" : "asset.retired",
      entityType: "Asset",
      entityId: id,
      summary: active ? "Restored an appliance" : "Retired an appliance",
    });
  });
}

export async function listAssets(ctx: Ctx) {
  const rows = await db.asset.findMany({
    where: { householdId: ctx.householdId },
    include: {
      documents: documentSelect,
      tasks: { include: { costs: { where: { voidedAt: null } } }, orderBy: { createdAt: "desc" } },
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    brand: a.brand,
    model: a.model,
    serialNumber: a.serialNumber,
    purchaseDate: toISO(a.purchaseDate),
    purchasePrice: a.purchasePrice ? toPaise(a.purchasePrice) : null,
    warrantyExpiry: toISO(a.warrantyExpiry),
    notes: a.notes,
    active: a.active,
    documents: toDocuments(a.documents),
    services: a.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      date: toISO(t.completedDate) ?? toISO(t.expectedDate) ?? todayISO(t.createdAt),
      vendor: t.vendor,
      cost: t.costs.reduce((sum, c) => sum + toPaise(c.amount), 0),
    })),
  }));
}
export type AssetDTO = Awaited<ReturnType<typeof listAssets>>[number];
