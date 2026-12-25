import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { db } from "@/server/db";
import * as bills from "@/server/services/bills";
import * as budgets from "@/server/services/budgets";
import * as documents from "@/server/services/documents";
import * as expenses from "@/server/services/expenses";
import * as inventory from "@/server/services/inventory";
import * as maintenance from "@/server/services/maintenance";
import * as meals from "@/server/services/meals";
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
  ids.meal = (await meals.saveMeal(mine.a, undefined, meals.mealSchema.parse({ date: today, mealType: "LUNCH", dishes: [{ name: "Rice", ingredients: [{ itemId: ids.item, quantity: "1", unit: "KG" }] }] }))).id;
  ids.list = (await shopping.createList(mine.a, { name: "List" })).id;
  ids.task = (await maintenance.saveTask(mine.a, undefined, maintenance.taskSchema.parse({ title: "Tap", category: "PLUMBING", priority: "LOW" }))).id;
  ids.cost = (await maintenance.addTaskCost(mine.a, maintenance.taskCostSchema.parse({ taskId: ids.task, amount: "50", date: today, paidById: mine.a.memberId, paymentMethod: "CASH", split }))).id;
  ids.asset = (await maintenance.saveAsset(mine.a, undefined, maintenance.assetSchema.parse({ name: "Fridge" }))).id;
  ids.document = (await documents.createDocument(mine.a, new File(["%PDF-1.4"], "a.pdf"), { name: "Secret", category: "OTHER" })).id;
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
    expect(await maintenance.listTasks(x)).toEqual([]);
    expect(await maintenance.listAssets(x)).toEqual([]);
    expect(await documents.listDocuments(x)).toEqual([]);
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
      "mark attendance": () => staff.markAttendance(x, { staffId: ids.staff, date: today, status: "PRESENT", notes: undefined }),
      "read salary": () => staff.getStaffMonth(x, ids.staff, today.slice(0, 7)),
      "pay salary": () => staff.paySalary(x, staff.salaryPaymentSchema.parse({ ...pay, staffId: ids.staff, month: today.slice(0, 7) })),
      "delete meal": () => meals.deleteMeal(x, ids.meal),
      "cook meal": () => meals.confirmMeal(x, { id: ids.meal, items: [], allowNegative: false }),
      "copy meal": () => meals.copyMeal(x, { id: ids.meal, date: today, mealType: "DINNER" }),
      "use foreign ingredient": () => meals.saveMeal(x, undefined, meals.mealSchema.parse({ date: today, mealType: "SNACKS", dishes: [{ name: "x", ingredients: [{ itemId: ids.item, quantity: "1", unit: "KG" }] }] })),
      "add to list": () => shopping.addListItem(x, { listId: ids.list, name: "x", quantity: 1000, unit: "PCS", inventoryItemId: undefined }),
      "archive list": () => shopping.setListStatus(x, ids.list, "ARCHIVED"),
      "complete task": () => maintenance.setTaskStatus(x, ids.task, "COMPLETED"),
      "add cost": () => maintenance.addTaskCost(x, maintenance.taskCostSchema.parse({ ...pay, taskId: ids.task })),
      "void cost": () => maintenance.voidTaskCost(x, ids.cost),
      "retire asset": () => maintenance.setAssetActive(x, ids.asset, false),
      "download file": () => documents.getDownloadUrl(x, ids.version, false),
      "delete document": () => documents.setDocumentDeleted(x, ids.document, true),
      "replace document": () => documents.addVersion(x, ids.document, new File(["%PDF-1.4"], "a.pdf")),
      "attach to foreign expense": () => documents.createDocument(x, new File(["%PDF-1.4"], "a.pdf"), { name: "x", category: "OTHER" }, { expenseId: ids.expense }),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      await expect(attempt(), name).rejects.toMatchObject(NOT_FOUND);
    }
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
  });

  it("leaves the owner's data untouched", async () => {
    expect((await expenses.listExpenses(mine.a, {})).count).toBe(3);
    expect((await inventory.getItem(mine.a, ids.item))?.stock).toBe(6000);
    expect(await documents.listDocuments(mine.a)).toHaveLength(1);
  });
});
