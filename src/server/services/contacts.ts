import "server-only";
import { z } from "zod";
import { isPhone } from "@/lib/phone";
import { zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { notFound } from "@/server/errors";

export const contactSchema = z.object({
  name: zText("a name", 80),
  role: zText("what they do", 40),
  phone: zText("a phone number", 20).refine(isPhone, "Enter a phone number like 98765 43210."),
  notes: zOptText(200),
});

export async function saveContact(ctx: Ctx, id: string | undefined, input: z.output<typeof contactSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const data = { ...input, notes: input.notes ?? null };
    let contactId = id;
    if (contactId) {
      const updated = await tx.houseContact.updateMany({ where: { id: contactId, householdId: ctx.householdId }, data });
      if (!updated.count) throw notFound("That contact");
    } else {
      contactId = (await tx.houseContact.create({ data: { householdId: ctx.householdId, ...data } })).id;
    }
    await audit(tx, ctx, { action: id ? "contact.updated" : "contact.created", entityType: "HouseContact", entityId: contactId, summary: `${id ? "Updated" : "Added"} the contact ${input.name}, ${input.role.toLowerCase()}` });
    return { id: contactId };
  });
}

export async function deleteContact(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const contact = await tx.houseContact.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!contact) throw notFound("That contact");
    await tx.houseContact.delete({ where: { id } });
    await audit(tx, ctx, { action: "contact.deleted", entityType: "HouseContact", entityId: id, summary: `Removed the contact ${contact.name}` });
  });
}

export const listContacts = (ctx: Ctx) =>
  db.houseContact.findMany({ where: { householdId: ctx.householdId }, select: { id: true, name: true, role: true, phone: true, notes: true }, orderBy: [{ role: "asc" }, { name: "asc" }] });
export type ContactDTO = Awaited<ReturnType<typeof listContacts>>[number];

/** People whose number is already on another page, so nobody has to type it twice. */
export async function linkedContacts(ctx: Ctx) {
  const { householdId } = ctx;
  const [rents, staff, deliveries, tasks] = await Promise.all([
    db.rentRecord.findMany({ where: { householdId, active: true }, select: { landlordName: true, landlordContact: true } }),
    db.householdStaff.findMany({ where: { householdId, active: true }, select: { name: true, phone: true } }),
    db.delivery.findMany({ where: { householdId, endDate: null }, select: { name: true, vendorName: true, vendorPhone: true } }),
    db.maintenanceTask.findMany({ where: { householdId, vendorContact: { not: null } }, select: { vendor: true, vendorContact: true, title: true }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const all = [
    ...rents.map((r) => ({ name: r.landlordName ?? "Landlord", role: "Landlord", phone: r.landlordContact, href: "/rent" })),
    ...staff.map((s) => ({ name: s.name, role: "Maid", phone: s.phone, href: "/maid" })),
    ...deliveries.map((d) => ({ name: d.vendorName ?? d.name, role: d.name, phone: d.vendorPhone, href: "/deliveries" })),
    ...tasks.map((t) => ({ name: t.vendor ?? t.title, role: "Repairs", phone: t.vendorContact, href: "/maintenance" })),
  ];
  const seen = new Set<string>();
  return all.flatMap((c) => {
    if (!isPhone(c.phone) || seen.has(c.phone)) return [];
    seen.add(c.phone);
    return [{ ...c, phone: c.phone }];
  });
}
