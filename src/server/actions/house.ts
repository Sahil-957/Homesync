"use server";

import { z } from "zod";
import { zDate, zId, zOptId } from "@/lib/validation";
import { defineAction } from "@/server/action";
import * as chores from "@/server/services/chores";
import * as contacts from "@/server/services/contacts";
import * as deliveries from "@/server/services/deliveries";
import * as electricity from "@/server/services/electricity";
import * as house from "@/server/services/house";

const byId = z.object({ id: zId });

// Electricity
export const saveMeterReading = defineAction(electricity.meterSchema, (ctx, input) => electricity.saveMeterReading(ctx, input));
export const deleteMeterReading = defineAction(byId, (ctx, { id }) => electricity.deleteMeterReading(ctx, id));
export const saveElectricityRate = defineAction(electricity.rateSchema, electricity.saveElectricityRate);

// Deliveries
export const saveDelivery = defineAction(deliveries.deliverySchema.extend({ id: zOptId }), (ctx, { id, ...input }) => deliveries.saveDelivery(ctx, id, input));
export const stopDelivery = defineAction(byId.extend({ endDate: zDate }), (ctx, { id, endDate }) => deliveries.setDeliveryEnd(ctx, id, endDate));
export const resumeDelivery = defineAction(byId, (ctx, { id }) => deliveries.setDeliveryEnd(ctx, id, null));
export const deleteDelivery = defineAction(byId, (ctx, { id }) => deliveries.deleteDelivery(ctx, id));
export const setDeliveryDays = defineAction(deliveries.deliveryDaysSchema, deliveries.setDeliveryDays);
export const addOneDelivery = defineAction(byId, (ctx, { id }) => deliveries.addOneToday(ctx, id));
export const payDelivery = defineAction(deliveries.deliveryPaymentSchema, (ctx, input) => deliveries.payDelivery(ctx, input));
export const voidDeliveryPayment = defineAction(byId, (ctx, { id }) => deliveries.voidDeliveryPayment(ctx, id));

// Chores
export const saveChore = defineAction(chores.choreSchema.extend({ id: zOptId }), (ctx, { id, ...input }) => chores.saveChore(ctx, id, input));
export const deleteChore = defineAction(byId, (ctx, { id }) => chores.deleteChore(ctx, id));
export const completeChore = defineAction(chores.choreDoneSchema, (ctx, input) => chores.completeChore(ctx, input));
export const undoChore = defineAction(byId, (ctx, { id }) => chores.undoChore(ctx, id));

// Contacts
export const saveContact = defineAction(contacts.contactSchema.extend({ id: zOptId }), (ctx, { id, ...input }) => contacts.saveContact(ctx, id, input));
export const deleteContact = defineAction(byId, (ctx, { id }) => contacts.deleteContact(ctx, id));

// Home screen
export const setSetupHidden = defineAction(z.object({ hidden: z.boolean() }), (ctx, { hidden }) => house.setSetupHidden(ctx, hidden));
