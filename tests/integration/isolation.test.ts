import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { db } from "@/server/db";
import * as bills from "@/server/services/bills";
import * as budgets from "@/server/services/budgets";
import * as chores from "@/server/services/chores";
import * as contacts from "@/server/services/contacts";
import * as deliveries from "@/server/services/deliveries";
import * as documents from "@/server/services/documents";
import * as electricity from "@/server/services/electricity";
import * as expenses from "@/server/services/expenses";
import { getHouse } from "@/server/services/house";
import * as inventory from "@/server/services/inventory";
import * as kitchen from "@/server/services/kitchen";
import * as maintenance from "@/server/services/maintenance";
import * as meals from "@/server/services/meals";
import * as ownExpenses from "@/server/services/own-expenses";
import * as purchases from "@/server/services/purchases";
import * as rent from "@/server/services/rent";
import { exportRows, EXPORTS, type ExportName } from "@/server/services/reports";
import * as settlements from "@/server/services/settlements";
import * as shopping from "@/server/services/shopping";
import * as staff from "@/server/services/staff";
import { createWorld, equal, expense, item, purchase, today, type World } from "./fixtures";

/** Household `mine` owns data. A member of `other` tries to reach all of it. */
let mine: World;
let other: World;
const ids: Record<string, string> = {};
const milk = { kind: "MILK", name: "Milk", unitName: "litre", quantity: "1", unitPrice: "60", startDate: today, vendorName: "Ganesh Dairy", vendorPhone: "9800000001" };
const plumber = { name: "Ravi", role: "Plumber", phone: "9800000002" };
const cab = { amount: "300", kind: "TRANSPORT", date: today, note: "Cab", trip: "Goa" };

beforeAll(async () => {
  [mine, other] = await Promise.all([createWorld(), createWorld()]);
  const split = equal(mine.a.memberId, mine.b.memberId);
  ids.expense = (await expenses.createExpense(mine.a, await expense(mine))).id;
  ids.settlement = (await settlements.createSettlement(mine.b, settlements.settlementSchema.parse({ fromId: mine.b.memberId, toId: mine.a.memberId, amount: "10", date: today, paymentMethod: "UPI" }))).id;
  ids.item = await item(mine, "Rice", "KG", { openingStock: "5" });
  ids.purchase = (await purchases.createPurchase(mine.a, purchase(mine, [{ itemId: ids.item, quantity: "1", unit: "KG", totalPrice: "80" }]))).id;
  ids.bill = (await bills.createBill(mine.a, bills.billSchema.parse({ type: "WATER", title: "Water", amount: "300", dueDate: today }))).id;
  ids.schedule = (await bills.createSchedule(mine.a, bills.scheduleSchema.parse({ type: "INTERNET", name: "Wi-Fi", categoryId: await mine.category("INTERNET"), frequency: "MONTHLY", estimatedAmount: "999", firstDueDate: addDays(today, 3) }))).id;
  ids.rent = (await rent.saveRentRecord(mine.a, undefined, rent.rentSchema.parse({ propertyName: "Flat", monthlyRent: "1", startDate: today, firstDueDate: today }))).id;
  ids.staff = (await staff.saveStaff(mine.a, undefined, staff.staffSchema.parse({ name: "L", monthlySalary: "5000", joiningDate: today, salaryDueDay: "1", deductionMode: "NONE" }))).id;
  ids.meal = (await meals.saveMeal(mine.a, undefined, meals.mealSchema.parse({ date: today, mealType: "LUNCH", dishes: [{ name: "Secret stew", ingredients: [{ itemId: ids.item, quantity: "1", unit: "KG" }] }] }))).id;
  ids.list = (await shopping.createList(mine.a, { name: "List" })).id;
  await kitchen.changeNeeds(mine.a, { add: "secret sauce, milk", drop: [] });
  ids.need = (await kitchen.listNeeds(mine.a)).find((n) => n.name === "Milk")!.id;
  ids.buy = (await kitchen.recordBuy(mine.a, kitchen.buySchema.parse({ itemIds: [(await kitchen.listNeeds(mine.a)).find((n) => n.name === "Secret sauce")!.id], amount: "20", date: today, paidById: mine.a.memberId, paymentMethod: "UPI", split }))).id;
  ids.task = (await maintenance.saveTask(mine.a, undefined, maintenance.taskSchema.parse({ title: "Tap", category: "PLUMBING", priority: "LOW" }))).id;
  ids.cost = (await maintenance.addTaskCost(mine.a, maintenance.taskCostSchema.parse({ taskId: ids.task, amount: "50", date: today, paidById: mine.a.memberId, paymentMethod: "CASH", split }))).id;
  ids.asset = (await maintenance.saveAsset(mine.a, undefined, maintenance.assetSchema.parse({ name: "Fridge" }))).id;
  ids.document = (await documents.createDocument(mine.a, new File(["%PDF-1.4"], "a.pdf"), { name: "Secret", category: "OTHER" })).id;
  await electricity.saveMeterReading(mine.a, electricity.meterSchema.parse({ date: today, reading: "100" }));
  ids.reading = (await db.meterReading.findFirstOrThrow({ where: { householdId: mine.a.householdId } })).id;
  ids.delivery = (await deliveries.saveDelivery(mine.a, undefined, deliveries.deliverySchema.parse(milk))).id;
  ids.deliveryPayment = (await deliveries.payDelivery(mine.a, deliveries.deliveryPaymentSchema.parse({ deliveryId: ids.delivery, month: today.slice(0, 7), amount: "60", date: today, paidById: mine.a.memberId, paymentMethod: "UPI", split }))).id;
  ids.chore = (await chores.saveChore(mine.a, undefined, chores.choreSchema.parse({ title: "Garbage", frequency: "DAILY", nextDue: today }))).id;
  await chores.completeChore(mine.a, { id: ids.chore, due: today, doneById: undefined });
  ids.contact = (await contacts.saveContact(mine.a, undefined, contacts.contactSchema.parse(plumber))).id;
  ids.duty = (await staff.saveDuty(mine.a, undefined, staff.dutySchema.parse({ staffId: ids.staff, title: "Dishes", visits: ["MORNING"] }))).id;
  await staff.setDutyDone(mine.a, { dutyId: ids.duty, date: today, visit: "MORNING", done: true });
  ids.rentBill = (await db.billPayment.findFirstOrThrow({ where: { householdId: mine.a.householdId, type: "RENT" } })).id;
  await bills.payBill(mine.a, ids.rentBill, bills.payBillSchema.parse({ amount: "1", paidDate: today, paidById: mine.a.memberId, paymentMethod: "UPI", split }));
  ids.own = (await ownExpenses.saveOwnExpense(mine.a, undefined, ownExpenses.ownExpenseSchema.parse(cab))).id;
  ids.version = (await db.documentVersion.findFirstOrThrow({ where: { documentId: ids.document } })).id;
});

const NOT_FOUND = { code: "NOT_FOUND" };

describe("household isolation", () => {
  it("shows an outsider nothing", async () => {
    const x = other.a;
    expect((await expenses.listExpenses(x, {})).count).toBe(0);
    expect(await settlements.listSettlements(x)).toEqual([]);
    expect((await settlements.getBalances(x)).transfers).toEqual([]);
    expect(await inventory.listItems(x)).toEqual([]);
    expect(await inventory.listMovements(x, { itemId: ids.item })).toEqual([]);
    expect(await inventory.getItem(x, ids.item)).toBeNull();
    expect(await purchases.getPurchase(x, ids.purchase)).toBeNull();
    expect((await purchases.getItemPrices(x, ids.item)).history).toEqual([]);
    expect(await bills.listBills(x, { status: "PENDING" })).toEqual([]);
    expect(await bills.listSchedules(x)).toEqual([]);
    expect(await rent.listRentRecords(x)).toEqual([]);
    expect(await staff.listStaff(x)).toEqual([]);
    expect(await meals.getMeal(x, ids.meal)).toBeNull();
    expect(await shopping.getShoppingList(x, ids.list)).toBeNull();
    expect(await kitchen.getKitchen(x)).toEqual({ needs: [], spent: 0, bought: [], cooking: { dishes: [], foods: [] }, own: [] });
    expect(await maintenance.listTasks(x)).toEqual([]);
    expect(await maintenance.listAssets(x)).toEqual([]);
    expect(await documents.listDocuments(x)).toEqual([]);
    expect(await electricity.getElectricity(x)).toMatchObject({ estimate: null, last: null, readings: [], bills: [], lastNoted: null });
    expect(await bills.lastNotedMeter(x)).toBeNull();
    expect(await deliveries.listDeliveries(x, today.slice(0, 7))).toEqual([]);
    expect(await deliveries.countDeliveries(x)).toBe(0);
    expect(await chores.listChores(x)).toEqual([]);
    expect((await chores.choreHistory(x)).recent).toEqual([]);
    expect(await contacts.listContacts(x)).toEqual([]);
    expect(await contacts.linkedContacts(x)).toEqual([]);
    expect(await staff.listDuties(x, today)).toEqual([]);
    expect(await staff.listDuties(x, today, ids.staff)).toEqual([]);
    expect(await rent.getRentReceipt(x, ids.rentBill)).toBeNull();
    expect((await rent.rentYear(x)).every((m) => m.state === "NONE")).toBe(true);
    expect(Object.values(await meals.listDishIdeas(x)).flat()).not.toContain("Secret stew");
    expect(await getHouse(x)).toMatchObject({ rent: null, deliveries: [], chores: [], kitchen: { toBuy: [], spent: 0 }, setup: { kitchen: false, rent: false, electricity: false, maid: false, meals: false, deliveries: false, bills: false } });
    for (const name of Object.keys(EXPORTS) as ExportName[]) {
      expect(await exportRows(x, name, { from: addDays(today, -400), to: addDays(today, 60) }), name).toHaveLength(1);
    }
  });

  it("rejects every change an outsider attempts by ID", async () => {
    const x = other.a;
    const split = equal(x.memberId, other.b.memberId);
    const pay = { amount: "1", paidDate: today, date: today, paidById: x.memberId, paymentMethod: "UPI", split };
    const own = await expense(other);
    const attempts: Record<string, () => Promise<unknown>> = {
      "edit expense": () => expenses.updateExpense(x, ids.expense, own),
      "void expense": () => expenses.setExpenseVoided(x, ids.expense, true),
      "void settlement": () => settlements.voidSettlement(x, ids.settlement),
      "change stock": () => inventory.changeStock(x, { itemId: ids.item, kind: "WASTAGE", quantity: 1000, allowNegative: false, reason: undefined }),
      "deactivate item": () => inventory.setItemActive(x, ids.item, false),
      "void purchase": () => purchases.voidPurchase(x, ids.purchase),
      "edit purchase": () => purchases.updatePurchase(x, ids.purchase, purchase(other, [{ itemId: ids.item, quantity: "1", unit: "KG", totalPrice: "1" }])),
      "buy into foreign item": () => purchases.createPurchase(x, purchase(other, [{ itemId: ids.item, quantity: "1", unit: "KG", totalPrice: "1" }])),
      "pay bill": () => bills.payBill(x, ids.bill, bills.payBillSchema.parse(pay)),
      "skip bill": () => bills.setBillCancelled(x, ids.bill, true),
      "pause schedule": () => bills.setScheduleActive(x, ids.schedule, false),
      "end rent": () => rent.endRentRecord(x, ids.rent, today),
      "mark attendance": () => staff.markAttendance(x, { staffId: ids.staff, date: today, visits: { MORNING: "PRESENT" }, notes: undefined }),
      "read salary": () => staff.getStaffMonth(x, ids.staff, today.slice(0, 7)),
      "pay salary": () => staff.paySalary(x, staff.salaryPaymentSchema.parse({ ...pay, staffId: ids.staff, month: today.slice(0, 7) })),
      "delete meal": () => meals.deleteMeal(x, ids.meal),
      "cook meal": () => meals.confirmMeal(x, { id: ids.meal, items: [], allowNegative: false }),
      "copy meal": () => meals.copyMeal(x, { id: ids.meal, date: today, mealType: "DINNER" }),
      "use foreign ingredient": () => meals.saveMeal(x, undefined, meals.mealSchema.parse({ date: today, mealType: "SNACKS", dishes: [{ name: "x", ingredients: [{ itemId: ids.item, quantity: "1", unit: "KG" }] }] })),
      "add to list": () => shopping.addListItem(x, { listId: ids.list, name: "x", quantity: 1000, unit: "PCS", inventoryItemId: undefined }),
      "archive list": () => shopping.setListStatus(x, ids.list, "ARCHIVED"),
      "change amount to buy": () => kitchen.setNeedQuantity(x, { id: ids.need, quantity: 9000 }),
      "edit own expense": () => ownExpenses.saveOwnExpense(x, ids.own, ownExpenses.ownExpenseSchema.parse(cab)),
      "delete own expense": () => ownExpenses.deleteOwnExpense(x, ids.own),
      "undo kitchen purchase": () => kitchen.undoBuy(x, ids.buy),
      "complete task": () => maintenance.setTaskStatus(x, ids.task, "COMPLETED"),
      "add cost": () => maintenance.addTaskCost(x, maintenance.taskCostSchema.parse({ ...pay, taskId: ids.task })),
      "void cost": () => maintenance.voidTaskCost(x, ids.cost),
      "retire asset": () => maintenance.setAssetActive(x, ids.asset, false),
      "download file": () => documents.getDownloadUrl(x, ids.version, false),
      "delete document": () => documents.setDocumentDeleted(x, ids.document, true),
      "replace document": () => documents.addVersion(x, ids.document, new File(["%PDF-1.4"], "a.pdf")),
      "delete meter reading": () => electricity.deleteMeterReading(x, ids.reading),
      "edit delivery": () => deliveries.saveDelivery(x, ids.delivery, deliveries.deliverySchema.parse(milk)),
      "stop delivery": () => deliveries.setDeliveryEnd(x, ids.delivery, today),
      "delete delivery": () => deliveries.deleteDelivery(x, ids.delivery),
      "mark delivery": () => deliveries.setDeliveryDays(x, deliveries.deliveryDaysSchema.parse({ deliveryId: ids.delivery, from: today, quantity: "0" })),
      "add one delivery": () => deliveries.addOneToday(x, ids.delivery),
      "pay delivery": () => deliveries.payDelivery(x, deliveries.deliveryPaymentSchema.parse({ ...pay, deliveryId: ids.delivery, month: today.slice(0, 7) })),
      "void delivery payment": () => deliveries.voidDeliveryPayment(x, ids.deliveryPayment),
      "edit chore": () => chores.saveChore(x, ids.chore, chores.choreSchema.parse({ title: "x", frequency: "DAILY", nextDue: today })),
      "complete chore": () => chores.completeChore(x, { id: ids.chore, due: addDays(today, 1), doneById: undefined }),
      "undo chore": () => chores.undoChore(x, ids.chore),
      "delete chore": () => chores.deleteChore(x, ids.chore),
      "edit contact": () => contacts.saveContact(x, ids.contact, contacts.contactSchema.parse(plumber)),
      "delete contact": () => contacts.deleteContact(x, ids.contact),
      "add job": () => staff.saveDuty(x, undefined, staff.dutySchema.parse({ staffId: ids.staff, title: "x", visits: ["MORNING"] })),
      "edit job": () => staff.saveDuty(x, ids.duty, staff.dutySchema.parse({ staffId: ids.staff, title: "x", visits: ["MORNING"] })),
      "tick job": () => staff.setDutyDone(x, { dutyId: ids.duty, date: today, visit: "MORNING", done: false }),
      "remove job": () => staff.removeDuty(x, ids.duty),
      "attach to foreign expense": () => documents.createDocument(x, new File(["%PDF-1.4"], "a.pdf"), { name: "x", category: "OTHER" }, { expenseId: ids.expense }),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      await expect(attempt(), name).rejects.toMatchObject(NOT_FOUND);
    }
  });

  it("keeps a person’s own expenses from everyone else, the same household included", async () => {
    for (const x of [mine.b, other.a]) {
      expect(await ownExpenses.getOwnMonth(x, today.slice(0, 7))).toMatchObject({ expenses: [], total: 0, kinds: [] });
      expect(await ownExpenses.ownSpend(x, today.slice(0, 7))).toBe(0);
      expect(await ownExpenses.listTrips(x)).toEqual([]);
      expect((await ownExpenses.getTrip(x, "Goa")).expenses).toEqual([]);
      await expect(ownExpenses.saveOwnExpense(x, ids.own, ownExpenses.ownExpenseSchema.parse({ ...cab, amount: "1" }))).rejects.toMatchObject(NOT_FOUND);
      await expect(ownExpenses.deleteOwnExpense(x, ids.own)).rejects.toMatchObject(NOT_FOUND);
    }
    expect(await ownExpenses.getOwnMonth(mine.a, today.slice(0, 7))).toMatchObject({ expenses: [{ id: ids.own, amount: 30000, note: "Cab" }], total: 30000 });
  });

  it("keeps another household’s kitchen list out of reach", async () => {
    const x = other.a;
    const buy = { itemIds: [ids.need], amount: "1", date: today, paidById: x.memberId, paymentMethod: "UPI", split: equal(x.memberId) };
    await expect(kitchen.recordBuy(x, kitchen.buySchema.parse(buy))).rejects.toMatchObject({ code: "LIST_CHANGED" });
    await kitchen.changeNeeds(x, { add: "milk", drop: [] });
    await kitchen.changeNeeds(x, { add: undefined, drop: ["Milk"] });
    expect(await kitchen.listNeeds(x)).toEqual([]);
    expect(await kitchen.listNeeds(mine.a)).toHaveLength(1);
    await expect(kitchen.recordBuy(x, kitchen.buySchema.parse({ ...buy, itemIds: [], extra: "milk", paidById: mine.a.memberId }))).rejects.toMatchObject(NOT_FOUND);
  });

  it("rejects foreign members and categories inside an otherwise valid form", async () => {
    const x = other.a;
    const foreign = mine.a.memberId;
    await expect(expenses.createExpense(x, await expense(other, { paidById: foreign }))).rejects.toMatchObject(NOT_FOUND);
    await expect(expenses.createExpense(x, await expense(other, { split: equal(x.memberId, foreign) }))).rejects.toMatchObject(NOT_FOUND);
    await expect(expenses.createExpense(x, await expense(other, { categoryId: await mine.category("RENT") }))).rejects.toMatchObject(NOT_FOUND);
    await expect(budgets.setBudget(x, { month: today.slice(0, 7), categoryId: await mine.category("RENT"), amount: 1 })).rejects.toMatchObject(NOT_FOUND);
    const settlement = { fromId: x.memberId, toId: foreign, amount: "1", date: today, paymentMethod: "UPI", allowExcess: true } as const;
    await expect(settlements.createSettlement(x, settlements.settlementSchema.parse(settlement))).rejects.toMatchObject(NOT_FOUND);
    const chore = { title: "Sweep", frequency: "DAILY", nextDue: today };
    await expect(chores.saveChore(x, undefined, chores.choreSchema.parse({ ...chore, assignedToId: foreign }))).rejects.toMatchObject(NOT_FOUND);
    const own = await chores.saveChore(x, undefined, chores.choreSchema.parse(chore));
    await expect(chores.completeChore(x, { id: own.id, due: today, doneById: foreign })).rejects.toMatchObject(NOT_FOUND);
    const { id } = await deliveries.saveDelivery(x, undefined, deliveries.deliverySchema.parse(milk));
    await expect(deliveries.payDelivery(x, deliveries.deliveryPaymentSchema.parse({ deliveryId: id, month: today.slice(0, 7), amount: "60", date: today, paidById: foreign, paymentMethod: "UPI", split: equal(x.memberId) }))).rejects.toMatchObject(NOT_FOUND);
  });

  it("leaves the owner's data untouched", async () => {
    // The expense, the purchase, the repair, the milk, the kitchen shopping and the rent.
    expect((await expenses.listExpenses(mine.a, {})).count).toBe(6);
    expect(await kitchen.listNeeds(mine.a)).toMatchObject([{ name: "Milk", quantity: 1000 }]);
    expect(await deliveries.listDeliveries(mine.a, today.slice(0, 7))).toMatchObject([{ name: "Milk", endDate: null, paid: 6000, left: 0 }]);
    expect(await chores.listChores(mine.a)).toMatchObject([{ title: "Garbage", nextDue: addDays(today, 1) }]);
    expect(await contacts.listContacts(mine.a)).toMatchObject([{ name: "Ravi", role: "Plumber" }]);
    expect(await staff.listDuties(mine.a, today)).toMatchObject([{ title: "Dishes", done: ["MORNING"] }]);
    expect((await electricity.getElectricity(mine.a)).readings).toHaveLength(1);
    expect((await inventory.getItem(mine.a, ids.item))?.stock).toBe(6000);
    expect(await documents.listDocuments(mine.a)).toHaveLength(1);
  });
});
