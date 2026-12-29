"use server";

import { z } from "zod";
import { TASK_STATUSES } from "@/lib/constants";
import { zEnum, zId, zMonth, zOptId } from "@/lib/validation";
import { defineAction } from "@/server/action";
import * as documents from "@/server/services/documents";
import * as maintenance from "@/server/services/maintenance";
import * as staff from "@/server/services/staff";

const byId = z.object({ id: zId });

// Maid
export const saveStaff = defineAction(z.intersection(staff.staffSchema, z.object({ id: zOptId })), (ctx, { id, ...input }) =>
  staff.saveStaff(ctx, id, input),
);
export const setStaffActive = defineAction(byId.extend({ active: z.boolean() }), (ctx, { id, active }) => staff.setStaffActive(ctx, id, active));
export const markAttendance = defineAction(staff.attendanceSchema, (ctx, input) => staff.markAttendance(ctx, input));
export const saveDuty = defineAction(staff.dutySchema.extend({ id: zOptId }), (ctx, { id, ...input }) => staff.saveDuty(ctx, id, input));
export const removeDuty = defineAction(byId, (ctx, { id }) => staff.removeDuty(ctx, id));
export const setDutyDone = defineAction(staff.dutyDoneSchema, (ctx, input) => staff.setDutyDone(ctx, input));
export const setSalaryAdjustment = defineAction(staff.adjustmentSchema, (ctx, input) => staff.setAdjustment(ctx, input));
export const setSalaryFinal = defineAction(z.object({ staffId: zId, month: zMonth, final: z.boolean() }), (ctx, input) =>
  staff.setPeriodFinal(ctx, input.staffId, input.month, input.final),
);
export const paySalary = defineAction(staff.salaryPaymentSchema, (ctx, input) => staff.paySalary(ctx, input));
export const voidSalaryPayment = defineAction(byId, (ctx, { id }) => staff.voidSalaryPayment(ctx, id));

// Maintenance
export const saveTask = defineAction(maintenance.taskSchema.extend({ id: zOptId }), async (ctx, { id, ...input }, files) => {
  const task = await maintenance.saveTask(ctx, id, input);
  return { warning: await documents.attachFiles(ctx, files, "MAINTENANCE_RECEIPT", input.title, { maintenanceTaskId: task.id }) };
});
export const setTaskStatus = defineAction(byId.extend({ status: zEnum(TASK_STATUSES) }), (ctx, { id, status }) =>
  maintenance.setTaskStatus(ctx, id, status),
);
export const addTaskCost = defineAction(maintenance.taskCostSchema, async (ctx, input, files) => {
  const { expenseId } = await maintenance.addTaskCost(ctx, input);
  return { warning: await documents.attachFiles(ctx, files, "MAINTENANCE_RECEIPT", "Maintenance receipt", { expenseId }) };
});
export const voidTaskCost = defineAction(byId, (ctx, { id }) => maintenance.voidTaskCost(ctx, id));
export const saveAsset = defineAction(maintenance.assetSchema.extend({ id: zOptId }), async (ctx, { id, ...input }, files) => {
  const asset = await maintenance.saveAsset(ctx, id, input);
  return { warning: await documents.attachFiles(ctx, files, "APPLIANCE_WARRANTY", input.name, { assetId: asset.id }) };
});
export const setAssetActive = defineAction(byId.extend({ active: z.boolean() }), (ctx, { id, active }) =>
  maintenance.setAssetActive(ctx, id, active),
);

// Documents
export const uploadDocument = defineAction(documents.documentSchema, (ctx, input, files) => documents.createDocument(ctx, files[0], input));
export const updateDocument = defineAction(documents.documentSchema.extend({ id: zId }), (ctx, { id, ...input }) =>
  documents.updateDocument(ctx, id, input),
);
export const uploadVersion = defineAction(byId, (ctx, { id }, files) => documents.addVersion(ctx, id, files[0]));
export const setDocumentDeleted = defineAction(byId.extend({ deleted: z.boolean() }), (ctx, { id, deleted }) =>
  documents.setDocumentDeleted(ctx, id, deleted),
);
