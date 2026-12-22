"use server";

import {
  createCustomerSchema,
  createSupplierSchema,
  partyNotesSchema,
  updateCustomerSchema,
  updateSupplierSchema,
} from "@/lib/validations/parties";
import { defineAction, idsInput } from "@/server/action";
import * as parties from "@/server/services/parties";

/** Customers and suppliers are separate permission modules over one table. */
export const saveCustomer = defineAction(
  updateCustomerSchema,
  ["customers", "edit"],
  async (ctx, input) => parties.saveParty(ctx, input),
);
export const saveSupplier = defineAction(
  updateSupplierSchema,
  ["suppliers", "edit"],
  async (ctx, input) => parties.saveParty(ctx, input),
);

export const createCustomer = defineAction(
  createCustomerSchema,
  ["customers", "create"],
  async (ctx, input) => parties.saveParty(ctx, input),
);
export const createSupplier = defineAction(
  createSupplierSchema,
  ["suppliers", "create"],
  async (ctx, input) => parties.saveParty(ctx, input),
);

// Separate actions per direction so they can be handed to the list's bulk bar as-is.
export const deactivateCustomers = defineAction(idsInput, ["customers", "edit"], async (ctx, { ids }) => parties.setPartyActive(ctx, "CUSTOMER", ids, false));
export const reactivateCustomers = defineAction(idsInput, ["customers", "edit"], async (ctx, { ids }) => parties.setPartyActive(ctx, "CUSTOMER", ids, true));
export const deactivateSuppliers = defineAction(idsInput, ["suppliers", "edit"], async (ctx, { ids }) => parties.setPartyActive(ctx, "SUPPLIER", ids, false));
export const reactivateSuppliers = defineAction(idsInput, ["suppliers", "edit"], async (ctx, { ids }) => parties.setPartyActive(ctx, "SUPPLIER", ids, true));

export const deleteCustomers = defineAction(idsInput, ["customers", "delete"], async (ctx, { ids }) => parties.deleteParties(ctx, "CUSTOMER", ids));
export const deleteSuppliers = defineAction(idsInput, ["suppliers", "delete"], async (ctx, { ids }) => parties.deleteParties(ctx, "SUPPLIER", ids));

export const updateCustomerNotes = defineAction(partyNotesSchema, ["customers", "edit"], async (ctx, { id, notes }) => parties.updatePartyNotes(ctx, "CUSTOMER", id, notes));
export const updateSupplierNotes = defineAction(partyNotesSchema, ["suppliers", "edit"], async (ctx, { id, notes }) => parties.updatePartyNotes(ctx, "SUPPLIER", id, notes));
