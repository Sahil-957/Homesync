"use server";

import { z } from "zod";
import { monthOf } from "@/lib/dates";
import { zId, zOptId } from "@/lib/validation";
import { defineAction } from "@/server/action";
import * as own from "@/server/services/own-expenses";

export const saveOwnExpense = defineAction(own.ownExpenseSchema.extend({ id: zOptId }), async (ctx, { id, ...input }) => {
  await own.saveOwnExpense(ctx, id, input);
  return { month: monthOf(input.date) };
});
export const deleteOwnExpense = defineAction(z.object({ id: zId }), (ctx, { id }) => own.deleteOwnExpense(ctx, id));
