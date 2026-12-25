import "server-only";
import { z } from "zod";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INVENTORY_CATEGORIES, DEFAULT_LOCATIONS } from "@/lib/constants";
import { zBool, zId, zInt, zOptId, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { DomainError, isUniqueViolation, notFound } from "@/server/errors";
import { findUsableInvite } from "@/server/services/invites";

export const createHouseholdSchema = z.object({
  name: zText("a household name", 60),
  displayName: zText("your name", 40),
  address: zOptText(200),
});

export async function createHousehold(userId: string, input: z.output<typeof createHouseholdSchema>): Promise<Ctx> {
  return transaction(async (tx) => {
    const household = await tx.household.create({ data: { name: input.name, address: input.address } });
    const member = await tx.householdMember.create({
      data: { householdId: household.id, userId, displayName: input.displayName, role: "ADMIN" },
    });
    await tx.category.createMany({
      data: [
        ...DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
          householdId: household.id,
          kind: "EXPENSE" as const,
          systemKey: c.key,
          name: c.name,
          sortOrder: i,
        })),
        ...DEFAULT_INVENTORY_CATEGORIES.map((c, i) => ({
          householdId: household.id,
          kind: "INVENTORY" as const,
          systemKey: c.key,
          name: c.name,
          isSupply: c.isSupply ?? false,
          sortOrder: i,
        })),
      ],
    });
    await tx.inventoryLocation.createMany({
      data: DEFAULT_LOCATIONS.map((name) => ({ householdId: household.id, name })),
    });
    const ctx: Ctx = { householdId: household.id, memberId: member.id, role: "ADMIN" };
    await audit(tx, ctx, {
      action: "household.created",
      entityType: "Household",
      entityId: household.id,
      summary: `Created the household “${household.name}”`,
    });
    return ctx;
  });
}

export async function acceptInvite(userId: string, token: string, displayName: string): Promise<Ctx> {
  const invite = await findUsableInvite(token);
  if (!invite) {
    throw new DomainError("INVITE_INVALID", "This invite link has expired or was already used. Ask for a new one.");
  }
  try {
    return await transaction(async (tx) => {
      const claimed = await tx.householdInvite.updateMany({
        where: { id: invite.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count === 0) throw new DomainError("INVITE_INVALID", "This invite link was already used.");
      const member = await tx.householdMember.create({
        data: { householdId: invite.householdId, userId, displayName, role: invite.role },
      });
      const ctx: Ctx = { householdId: invite.householdId, memberId: member.id, role: invite.role };
      await audit(tx, ctx, {
        action: "member.joined",
        entityType: "HouseholdMember",
        entityId: member.id,
        summary: `${displayName} joined the household`,
      });
      return ctx;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("ALREADY_MEMBER", "You already belong to this household.");
    throw error;
  }
}

export const updateHouseholdSchema = z.object({
  name: zText("a household name", 60),
  address: zOptText(200),
  billReminderDays: zInt(0, 30),
  expiryAlertDays: zInt(0, 60),
  warrantyAlertDays: zInt(0, 180),
});

export async function updateHousehold(ctx: Ctx, input: z.output<typeof updateHouseholdSchema>) {
  await transaction(async (tx) => {
    await tx.household.update({
      where: { id: ctx.householdId },
      data: { ...input, address: input.address ?? null },
    });
    await audit(tx, ctx, {
      action: "household.updated",
      entityType: "Household",
      entityId: ctx.householdId,
      summary: "Updated household settings",
      metadata: input,
    });
  });
}

export const updateProfileSchema = z.object({ displayName: zText("your name", 40) });

export async function updateProfile(ctx: Ctx, input: z.output<typeof updateProfileSchema>) {
  await transaction(async (tx) => {
    await tx.householdMember.update({ where: { id: ctx.memberId }, data: input });
    await audit(tx, ctx, {
      action: "member.updated",
      entityType: "HouseholdMember",
      entityId: ctx.memberId,
      summary: `Changed display name to ${input.displayName}`,
    });
  });
}

// ── Categories and locations ──

export const saveCategorySchema = z.object({
  id: zOptId,
  kind: z.enum(["EXPENSE", "INVENTORY"]),
  name: zText("a category name", 40),
  isSupply: zBool,
});

export async function saveCategory(ctx: Ctx, input: z.output<typeof saveCategorySchema>) {
  const { id, kind, name } = input;
  const isSupply = kind === "INVENTORY" && input.isSupply;
  try {
    return await transaction(async (tx) => {
      if (id) {
        const updated = await tx.category.updateMany({
          where: { id, kind, householdId: ctx.householdId },
          data: { name, isSupply },
        });
        if (!updated.count) throw notFound("That category");
      } else {
        await tx.category.create({
          data: { householdId: ctx.householdId, kind, name, isSupply, sortOrder: 100 },
        });
      }
      await audit(tx, ctx, {
        action: id ? "category.updated" : "category.created",
        entityType: "Category",
        entityId: id,
        summary: `${id ? "Renamed a category to" : "Added the category"} “${name}”`,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("DUPLICATE", "You already have a category with this name.", "name");
    throw error;
  }
}

export async function setCategoryActive(ctx: Ctx, id: string, active: boolean) {
  await transaction(async (tx) => {
    const category = await tx.category.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!category) throw notFound("That category");
    if (!active && category.systemKey) {
      throw new DomainError("SYSTEM_CATEGORY", "Built-in categories can be renamed but not hidden, because bills and purchases use them.");
    }
    await tx.category.update({ where: { id }, data: { active } });
    await audit(tx, ctx, {
      action: "category.updated",
      entityType: "Category",
      entityId: id,
      summary: `${active ? "Restored" : "Hid"} the category “${category.name}”`,
    });
  });
}

export const listCategories = (householdId: string, kind: "EXPENSE" | "INVENTORY", includeHidden = false) =>
  db.category.findMany({
    where: { householdId, kind, ...(includeHidden ? {} : { active: true }) },
    select: { id: true, name: true, systemKey: true, isSupply: true, active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

export const listLocations = (householdId: string) =>
  db.inventoryLocation.findMany({ where: { householdId }, select: { id: true, name: true }, orderBy: { name: "asc" } });

export const createLocationSchema = z.object({ name: zText("a location name", 40) });

export async function createLocation(ctx: Ctx, input: z.output<typeof createLocationSchema>) {
  try {
    return await db.inventoryLocation.create({ data: { householdId: ctx.householdId, name: input.name } });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("DUPLICATE", "You already have a location with this name.", "name");
    throw error;
  }
}

export const idSchema = z.object({ id: zId });

export async function deleteLocation(ctx: Ctx, id: string) {
  const removed = await db.inventoryLocation.deleteMany({ where: { id, householdId: ctx.householdId } });
  if (!removed.count) throw notFound("That location");
}

/** Serialises operations that must see a settled view of the household's money. */
export async function lockHousehold(tx: Tx, ctx: Ctx) {
  await tx.$queryRaw`SELECT "id" FROM "Household" WHERE "id" = ${ctx.householdId}::uuid FOR UPDATE`;
}
