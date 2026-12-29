import { beforeEach, describe, expect, it } from "vitest";
import { addDays, monthOf, monthStart, shiftMonth } from "@/lib/dates";
import { toMilli } from "@/lib/units";
import { db } from "@/server/db";
import * as documents from "@/server/services/documents";
import { acceptInvite } from "@/server/services/households";
import { createInvite } from "@/server/services/invites";
import * as maintenance from "@/server/services/maintenance";
import * as meals from "@/server/services/meals";
import { exportRows, householdReport } from "@/server/services/reports";
import { addMissingIngredients, getShoppingList } from "@/server/services/shopping";
import * as staff from "@/server/services/staff";
import { readLocalSigned } from "@/server/storage";
import { subscriptionSchema } from "@/server/services/push";
import { createWorld, equal, item, ledgerMatches, outcomes, stockOf, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});
const split = () => equal(w.a.memberId, w.b.memberId);

describe("maid", () => {
  const lastMonth = shiftMonth(monthOf(today), -1);
  const hire = async (extra: Record<string, unknown> = {}) =>
    (await staff.saveStaff(w.a, undefined, staff.staffSchema.parse({ name: "Lakshmi", monthlySalary: "6000", joiningDate: monthStart(shiftMonth(lastMonth, -2)), salaryDueDay: "5", deductionMode: "NONE", ...extra }))).id;
  const markVisits = (staffId: string, date: string, visits: Record<string, string | null>, notes?: string) => staff.markAttendance(w.b, staff.attendanceSchema.parse({ staffId, date, visits, notes }));
  const mark = (staffId: string, date: string, status: string | null = null) => markVisits(staffId, date, { MORNING: status, EVENING: status });
  const pay = (staffId: string, amount: string) =>
    staff.paySalary(w.a, staff.salaryPaymentSchema.parse({ staffId, month: lastMonth, amount, date: today, paidById: w.a.memberId, paymentMethod: "CASH", split: split() }));

  it("keeps payable and paid salary apart, and blocks paying twice", async () => {
    const id = await hire();
    await mark(id, `${lastMonth}-03`, "ABSENT");
    expect((await staff.getStaffMonth(w.a, id, lastMonth)).breakdown).toMatchObject({ absent: 1, payablePaise: 600000 });
    await pay(id, "2000");
    expect(await staff.getStaffMonth(w.a, id, lastMonth)).toMatchObject({ paid: 200000, outstanding: 400000 });
    await expect(pay(id, "4001")).rejects.toMatchObject({ code: "EXCESS_PAYMENT" });
    expect(await outcomes([pay(id, "4000"), pay(id, "4000")])).toEqual({ ok: 1, codes: ["ALREADY_PAID"] });
    expect(await db.expense.count({ where: { householdId: w.a.householdId, source: "SALARY" } })).toBe(2);
    expect((await staff.listSalaryDue(w.a)).some((d) => d.month === lastMonth)).toBe(false);
  });

  it("applies the household's deduction rules and freezes finalised months", async () => {
    const id = await hire({ deductionMode: "PER_DAY", perDayBasis: "FIXED_30", paidLeavesAllowed: "1" });
    for (const day of ["03", "04", "05"]) await mark(id, `${lastMonth}-${day}`, "ABSENT");
    await staff.setAdjustment(w.a, staff.adjustmentSchema.parse({ staffId: id, month: lastMonth, adjustment: "500", adjustmentReason: "Festival bonus" }));
    expect((await staff.getStaffMonth(w.a, id, lastMonth)).breakdown).toMatchObject({ deductibleDays: 2, deductionPaise: 40000, payablePaise: 610000 });
    await staff.setPeriodFinal(w.a, id, lastMonth, true);
    await expect(mark(id, `${lastMonth}-06`, "ABSENT")).rejects.toMatchObject({ code: "PERIOD_FINAL" });
    await staff.saveStaff(w.a, id, staff.staffSchema.parse({ name: "Lakshmi", monthlySalary: "7000", joiningDate: monthStart(shiftMonth(lastMonth, -2)), salaryDueDay: "5", deductionMode: "NONE" }));
    expect((await staff.getStaffMonth(w.a, id, lastMonth)).breakdown.payablePaise).toBe(610000);
  });

  it("lets either member correct or clear a day, but not invent the future", async () => {
    const id = await hire();
    await mark(id, today, "PRESENT");
    await mark(id, today, "LEAVE");
    expect(await db.staffAttendance.count({ where: { staffId: id } })).toBe(2);
    await mark(id, today);
    expect(await db.staffAttendance.count({ where: { staffId: id } })).toBe(0);
    await expect(mark(id, addDays(today, 1), "PRESENT")).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await expect(markVisits(id, addDays(today, 1), { MORNING: "LEAVE", EVENING: "ABSENT" })).rejects.toMatchObject({ code: "FUTURE_DATE" });
    expect(await db.staffAttendance.count({ where: { staffId: id } })).toBe(0);
  });

  it("marks the morning and evening visits separately", async () => {
    const id = await hire({ deductionMode: "PER_DAY", perDayBasis: "FIXED_30" });
    const day = `${lastMonth}-03`;
    // Both brothers mark a visit at the same moment, and neither is lost.
    await Promise.all([markVisits(id, day, { MORNING: "PRESENT" }, "Came late"), markVisits(id, day, { EVENING: "ABSENT" })]);
    const month = await staff.getStaffMonth(w.a, id, lastMonth);
    expect(month.days).toEqual([{ date: day, MORNING: "PRESENT", EVENING: "ABSENT", notes: "Came late" }]);
    expect(month.breakdown).toMatchObject({ present: 0.5, absent: 0.5, deductibleDays: 0.5, deductionPaise: 10000, payablePaise: 590000 });

    const range = { from: monthStart(lastMonth), to: today };
    expect((await householdReport(w.a, range)).attendance).toEqual([{ staff: "Lakshmi", month: lastMonth, PRESENT: 0.5, ABSENT: 0.5, LEAVE: 0, HOLIDAY: 0 }]);
    expect((await exportRows(w.a, "attendance", range)).map((row) => row.slice(1, 5))).toEqual([["Name", "Morning", "Evening", "Notes"], ["Lakshmi", "Present", "Absent", "Came late"]]);

    // Clearing one visit leaves the other alone, and saving with no change adds nothing to the history.
    const lines = () => db.activityLog.findMany({ where: { householdId: w.a.householdId, action: "attendance.marked" }, orderBy: { createdAt: "asc" }, select: { summary: true } });
    await markVisits(id, day, { MORNING: "PRESENT", EVENING: null }, "Came late");
    await markVisits(id, day, { MORNING: "PRESENT", EVENING: null }, "Came late");
    expect((await staff.getStaffMonth(w.a, id, lastMonth)).days).toMatchObject([{ MORNING: "PRESENT", EVENING: null }]);
    expect((await lines()).slice(2).map((l) => l.summary)).toEqual([expect.stringMatching(/^Cleared Lakshmi’s attendance on 03 .* \(evening\)$/)]);
  });

  it("asks for two visits a day unless told once", async () => {
    const twice = await hire();
    const once = await hire({ visitsPerDay: "1" });
    const people = new Map((await staff.listStaff(w.a)).map((p) => [p.id, p.visitsPerDay]));
    expect([people.get(twice), people.get(once)]).toEqual([2, 1]);
    expect(staff.staffSchema.safeParse({ name: "L", monthlySalary: "1", joiningDate: today, salaryDueDay: "1", deductionMode: "NONE", visitsPerDay: "3" }).success).toBe(false);
  });
});

describe("meals", () => {
  const plan = (rice: string, dal: string) =>
    meals.mealSchema.parse({
      date: today,
      mealType: "DINNER",
      dishes: [{ name: "Dal rice", ingredients: [{ itemId: rice, quantity: "300", unit: "G" }, { itemId: dal, quantity: "0.2", unit: "KG" }] }],
    });

  it("checks stock, suggests shopping, and deducts only on confirmation", async () => {
    const [rice, dal] = [await item(w, "Rice", "KG", { openingStock: "2" }), await item(w, "Toor dal", "KG", { openingStock: "0.05" }, "PULSES")];
    const { id } = await meals.saveMeal(w.a, undefined, plan(rice, dal));
    expect(await stockOf(rice)).toBe(2);
    expect(await meals.getRequirements(w.a, today, today)).toEqual([
      expect.objectContaining({ name: "Toor dal", requiredMilli: 200, missingMilli: 150 }),
      expect.objectContaining({ name: "Rice", requiredMilli: 300, missingMilli: 0 }),
    ]);
    const { listId } = await addMissingIngredients(w.a, today, today);
    expect((await getShoppingList(w.a, listId))!.items.map((i) => [i.name, i.quantity, i.source])).toEqual([["Toor dal", 150, "MEAL_PLAN"]]);

    const confirm = (allowNegative = false) =>
      meals.confirmMeal(w.b, { id, allowNegative, items: [{ itemId: rice, quantity: toMilli("0.25"), unit: "KG" }, { itemId: dal, quantity: toMilli(200), unit: "G" }] });
    await expect(confirm()).rejects.toMatchObject({ code: "NEGATIVE_STOCK" });
    expect((await meals.getMeal(w.a, id))?.cooked).toBe(false);
    expect(await outcomes([confirm(true), confirm(true)])).toEqual({ ok: 1, codes: ["CONSUMED"] });
    expect([await stockOf(rice), await stockOf(dal)]).toEqual([1.75, -0.15]);
    expect(await meals.getRequirements(w.a, today, today)).toEqual([]);

    await meals.undoMeal(w.a, id);
    expect([await stockOf(rice), await stockOf(dal)]).toEqual([2, 0.05]);
    await confirm(true);
    await meals.undoMeal(w.a, id);
    expect([await stockOf(rice), await ledgerMatches(dal)]).toEqual([2, true]);
  });

  it("allows one plan per slot and copies meals", async () => {
    const [rice, dal] = [await item(w, "Rice"), await item(w, "Toor dal", "KG", {}, "PULSES")];
    const { id } = await meals.saveMeal(w.a, undefined, plan(rice, dal));
    await expect(meals.saveMeal(w.b, undefined, plan(rice, dal))).rejects.toMatchObject({ code: "DUPLICATE" });
    await meals.copyMeal(w.a, { id, date: addDays(today, 1), mealType: "LUNCH" });
    expect((await meals.getRequirements(w.a, today, addDays(today, 1)))[0].requiredMilli).toBe(600);
  });
});

describe("maintenance", () => {
  it("adds costs as linked expenses and shows service history", async () => {
    const asset = await maintenance.saveAsset(w.a, undefined, maintenance.assetSchema.parse({ name: "Washing machine", warrantyExpiry: addDays(today, 10) }));
    const task = await maintenance.saveTask(w.a, undefined, maintenance.taskSchema.parse({ title: "Drum noise", category: "APPLIANCE", priority: "HIGH", assetId: asset.id }));
    const cost = maintenance.taskCostSchema.parse({ taskId: task.id, amount: "850", date: today, paidById: w.b.memberId, paymentMethod: "CASH", split: split() });
    const { id } = await maintenance.addTaskCost(w.b, cost);
    await maintenance.setTaskStatus(w.a, task.id, "COMPLETED");
    expect((await maintenance.listAssets(w.a))[0].services[0]).toMatchObject({ title: "Drum noise", status: "COMPLETED", cost: 85000, date: today });
    expect((await householdReport(w.a, { from: today, to: today })).maintenanceTotal).toBe(85000);
    await maintenance.voidTaskCost(w.a, id);
    expect(await db.expense.count({ where: { householdId: w.a.householdId, voidedAt: null } })).toBe(0);
  });
});

describe("documents", () => {
  const pdf = (text: string, name = "bill.pdf") => new File([`%PDF-1.4 ${text}`], name, { type: "application/pdf" });
  const tokenOf = async (versionId: string) => new URL(await documents.getDownloadUrl(w.b, versionId, true), "http://x").searchParams.get("token")!;

  it("keeps every version behind signed, tamper-proof links", async () => {
    const { id } = await documents.createDocument(w.a, pdf("one"), { name: "Agreement", category: "RENT_AGREEMENT" });
    await documents.addVersion(w.b, id, pdf("two"));
    const [doc] = await documents.listDocuments(w.a, { q: "agree" });
    expect(doc.versions.map((v) => [v.version, v.uploadedBy])).toEqual([[2, "Bala"], [1, "Asha"]]);
    const token = await tokenOf(doc.versions[1].id);
    expect((await readLocalSigned(token))?.body.toString()).toBe("%PDF-1.4 one");
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(Buffer.from(payload, "base64url").toString().replace(/"exp":\d+/, '"exp":9999999999')).toString("base64url");
    expect(await readLocalSigned(`${forged}.${signature}`)).toBeNull();
  });

  it("judges files by their contents, not their name", async () => {
    const fake = new File(["<script>alert(1)</script>"], "invoice.pdf", { type: "application/pdf" });
    await expect(documents.createDocument(w.a, fake, { name: "x", category: "OTHER" })).rejects.toMatchObject({ code: "FILE_TYPE" });
    const big = new File([`%PDF-${"0".repeat(5 * 1024 * 1024)}`], "big.pdf");
    await expect(documents.createDocument(w.a, big, { name: "x", category: "OTHER" })).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });
});

it("accepts an invite only once", async () => {
  const { token } = await createInvite(w.a);
  const user = (n: string) => db.user.create({ data: { name: n, email: `${crypto.randomUUID()}@example.test` } });
  const [c, d] = [await user("C"), await user("D")];
  const result = await outcomes([acceptInvite(c.id, token, "C"), acceptInvite(d.id, token, "D")]);
  expect(result).toEqual({ ok: 1, codes: ["INVITE_INVALID"] });
});

describe("push subscriptions", () => {
  const keys = { p256dh: "key", auth: "key" };
  it("accept only the browsers' own push services", () => {
    for (const endpoint of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://web.push.apple.com/abc", "https://wns2-pn1p.notify.windows.com/w/?token=abc"]) {
      expect(subscriptionSchema.safeParse({ endpoint, keys }).success, endpoint).toBe(true);
    }
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.example.com/x", "https://example.com/fcm.googleapis.com", "https://notfcm.googleapis.com.evil.test"]) {
      expect(subscriptionSchema.safeParse({ endpoint, keys }).success, endpoint).toBe(false);
    }
  });
});
