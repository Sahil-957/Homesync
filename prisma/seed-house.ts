import { addDays, isoWeekday, monthOf, monthStart, shiftMonth, toISO } from "@/lib/dates";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import * as chores from "@/server/services/chores";
import { contactSchema, saveContact } from "@/server/services/contacts";
import * as deliveries from "@/server/services/deliveries";
import { meterSchema, saveMeterReading } from "@/server/services/electricity";
import * as staff from "@/server/services/staff";

/** Demo data for the parts that run the house: meter, jobs, deliveries, chores and contacts. */
export async function seedHouse({ a, b, staffId, today, shared }: { a: Ctx; b: Ctx; staffId: string; today: string; shared: unknown }) {
  const thisMonth = monthOf(today);

  // ── Meter, about once a week since the last bill ──
  const billed = await db.utilityReading.findFirst({ where: { householdId: a.householdId }, orderBy: { readingDate: "desc" } });
  if (billed) {
    let reading = Number(billed.currentReading);
    let day = toISO(billed.readingDate);
    for (const [i, units] of [52, 47, 61, 55, 49].entries()) {
      day = addDays(day, 7);
      if (day > today) break;
      reading += units;
      await saveMeterReading(i % 2 ? b : a, meterSchema.parse({ date: day, reading: String(reading) }), today);
    }
  }

  // ── The maid's jobs ──
  const jobs: { title: string; visits: ("MORNING" | "EVENING")[]; weekdays?: number[] }[] = [
    { title: "Wash dishes", visits: ["MORNING", "EVENING"] },
    { title: "Sweep and mop", visits: ["MORNING"] },
    { title: "Clean bathroom", visits: ["MORNING"], weekdays: [2, 6] },
    { title: "Hang clothes", visits: ["EVENING"], weekdays: [1, 3, 5] },
  ];
  for (const job of jobs) {
    const { id } = await staff.saveDuty(a, undefined, staff.dutySchema.parse({ staffId, ...job }));
    for (let back = 3; back >= 1; back -= 1) {
      const date = addDays(today, -back);
      if (isoWeekday(date) === 7 || (job.weekdays && !job.weekdays.includes(isoWeekday(date)))) continue;
      for (const visit of job.visits) await staff.setDutyDone(b, { dutyId: id, date, visit, done: true }, today);
    }
  }

  // ── Deliveries, running since two months ago ──
  const started = monthStart(shiftMonth(thisMonth, -2));
  const add = async (input: Record<string, unknown>) => (await deliveries.saveDelivery(a, undefined, deliveries.deliverySchema.parse({ startDate: started, ...input }), today)).id;
  const milk = { kind: "MILK", name: "Milk", unitName: "litre", quantity: "1", unitPrice: "62", vendorName: "Ganesh Dairy", vendorPhone: "+91 98000 00004", startDate: started };
  const milkId = await add(milk);
  await deliveries.saveDelivery(a, milkId, deliveries.deliverySchema.parse({ ...milk, unitPrice: "64", from: monthStart(thisMonth) }), today);
  const water = await add({ kind: "WATER", name: "Water cans", unitName: "can", quantity: "0", unitPrice: "40", vendorName: "Aqua Supply", vendorPhone: "+91 98000 00005" });
  const paper = await add({ kind: "NEWSPAPER", name: "Weekend newspaper", unitName: "paper", quantity: "1", unitPrice: "8", weekdays: [6, 7] });
  const mark = (deliveryId: string, from: string, quantity: string, to?: string) => (to ?? from) <= today && deliveries.setDeliveryDays(b, deliveries.deliveryDaysSchema.parse({ deliveryId, from, quantity, to }));
  for (const back of [2, 1, 0]) {
    const month = shiftMonth(thisMonth, -back);
    await mark(milkId, `${month}-07`, "0");
    await mark(milkId, `${month}-15`, "2");
    if (back === 1) await mark(milkId, `${month}-20`, "0", `${month}-22`);
    for (const day of ["03", "09", "16", "22", "28"]) await mark(water, `${month}-${day}`, back === 1 && day === "16" ? "2" : "1");
  }
  for (const back of [2, 1]) {
    const month = shiftMonth(thisMonth, -back);
    for (const { id, left } of await deliveries.listDeliveries(a, month, today)) {
      // Last month's paper is still unpaid, so there is something to do.
      if (left <= 0 || (back === 1 && id === paper)) continue;
      const payer = back === 1 ? a : b;
      await deliveries.payDelivery(payer, deliveries.deliveryPaymentSchema.parse({ deliveryId: id, month, amount: String(Math.round(left / 100)), date: `${shiftMonth(month, 1)}-03` > today ? today : `${shiftMonth(month, 1)}-03`, paidById: payer.memberId, paymentMethod: "UPI", split: shared }), today);
    }
  }

  // ── Chores between the two of them ──
  const chore = async (input: Record<string, unknown>) => (await chores.saveChore(a, undefined, chores.choreSchema.parse(input))).id;
  const garbage = await chore({ title: "Take out the garbage", frequency: "DAILY", nextDue: addDays(today, -4), assignedToId: a.memberId, takeTurns: "on" });
  for (let back = 4; back >= 1; back -= 1) {
    const day = addDays(today, -back);
    await chores.completeChore(back % 2 ? b : a, { id: garbage, due: day, doneById: undefined }, day);
  }
  await chore({ title: "Clean the fridge", frequency: "MONTHLY", nextDue: addDays(today, -1), assignedToId: b.memberId });
  await chore({ title: "Change the water filter", frequency: "HALF_YEARLY", nextDue: addDays(today, 12), notes: "Cartridge size 10 inch" });
  await chore({ title: "Book a gas cylinder", frequency: "BIMONTHLY", nextDue: addDays(today, 19), assignedToId: a.memberId, takeTurns: "on" });

  // ── People to call ──
  for (const contact of [
    { role: "Electrician", name: "Imran Shaikh", phone: "+91 98000 00006", notes: "Comes after 6 pm" },
    { role: "Gas agency", name: "Lakeside Gas", phone: "+91 98000 00007" },
    { role: "Society office", name: "Lakeview Residency", phone: "+91 98000 00008", notes: "10 am to 6 pm" },
  ]) await saveContact(a, undefined, contactSchema.parse(contact));
}
