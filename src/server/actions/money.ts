"use server";

import { z } from "zod";
import { zDate, zId, zOptId, zOptText } from "@/lib/validation";
import { defineAction } from "@/server/action";
import * as bills from "@/server/services/bills";
import * as budgets from "@/server/services/budgets";
import { attachFiles } from "@/server/services/documents";
import * as expenses from "@/server/services/expenses";
import * as rent from "@/server/services/rent";
import * as settlements from "@/server/services/settlements";

const byId = z.object({ id: zId });

// Expenses
export const saveExpense = defineAction(expenses.expenseSchema.extend({ id: zOptId }), async (ctx, { id, ...input }, files) => {
  let expenseId = id;
  if (expenseId) await expenses.updateExpense(ctx, expenseId, input);
  else expenseId = (await expenses.createExpense(ctx, input)).id;
  return { warning: await attachFiles(ctx, files, "OTHER", `Receipt: ${input.title}`, { expenseId }) };
});
export const voidExpense = defineAction(byId.extend({ reason: zOptText(200) }), (ctx, { id, reason }) =>
  expenses.setExpenseVoided(ctx, id, true, reason),
);
export const restoreExpense = defineAction(byId, (ctx, { id }) => expenses.setExpenseVoided(ctx, id, false));

// Settlements and budgets
export const createSettlement = defineAction(settlements.settlementSchema, settlements.createSettlement);
export const voidSettlement = defineAction(byId, (ctx, { id }) => settlements.voidSettlement(ctx, id));
export const setBudget = defineAction(budgets.budgetSchema, budgets.setBudget, { adminOnly: true });

// Bills
const DOCUMENT_FOR_BILL = {
  RENT: "OTHER",
  ELECTRICITY: "ELECTRICITY_BILL",
  WATER: "WATER_BILL",
  INTERNET: "INTERNET_BILL",
  GAS: "OTHER",
  SUBSCRIPTION: "OTHER",
  OTHER: "OTHER",
} as const;

export const saveBill = defineAction(z.intersection(bills.billSchema, z.object({ id: zOptId })), async (ctx, { id, ...input }, files) => {
  let billPaymentId = id;
  if (billPaymentId) await bills.updateBill(ctx, billPaymentId, input);
  else billPaymentId = (await bills.createBill(ctx, input)).id;
  return { warning: await attachFiles(ctx, files, DOCUMENT_FOR_BILL[input.type], input.title, { billPaymentId }) };
});
export const payBill = defineAction(bills.payBillSchema.extend({ id: zId }), async (ctx, { id, ...input }, files) => {
  const { expenseId } = await bills.payBill(ctx, id, input);
  return { warning: await attachFiles(ctx, files, "OTHER", "Payment receipt", { expenseId }) };
});
export const undoBillPayment = defineAction(byId, (ctx, { id }) => bills.undoBillPayment(ctx, id));
export const cancelBill = defineAction(byId, (ctx, { id }) => bills.setBillCancelled(ctx, id, true));
export const reopenBill = defineAction(byId, (ctx, { id }) => bills.setBillCancelled(ctx, id, false));

export const saveSchedule = defineAction(z.intersection(bills.scheduleSchema, z.object({ id: zOptId })), async (ctx, { id, ...input }) => {
  if (id) await bills.updateSchedule(ctx, id, input);
  else await bills.createSchedule(ctx, input);
});
export const setScheduleActive = defineAction(byId.extend({ active: z.boolean() }), (ctx, { id, active }) =>
  bills.setScheduleActive(ctx, id, active),
);

// Rent
export const saveRent = defineAction(z.intersection(rent.rentSchema, z.object({ id: zOptId })), async (ctx, { id, ...input }, files) => {
  const record = await rent.saveRentRecord(ctx, id, input);
  return { warning: await attachFiles(ctx, files, "RENT_AGREEMENT", `Rent agreement: ${input.propertyName}`, { rentRecordId: record.id }) };
});
export const endRent = defineAction(byId.extend({ endDate: zDate }), (ctx, { id, endDate }) => rent.endRentRecord(ctx, id, endDate), {
  adminOnly: true,
});
export const addDeposit = defineAction(rent.depositSchema, rent.addDeposit);
export const voidDeposit = defineAction(byId, (ctx, { id }) => rent.voidDeposit(ctx, id));
