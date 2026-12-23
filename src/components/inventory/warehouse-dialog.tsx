"use client";

import type { ReactNode } from "react";

import { SwitchField, TextField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { warehouseSchema } from "@/lib/validations/inventory";
import { saveWarehouse } from "@/server/actions/inventory";

export interface WarehouseValues {
  id: string;
  code: string;
  name: string;
  addressLine1: string;
  city: string;
  phone: string;
  isDefault: boolean;
}

export function WarehouseDialog({ trigger, warehouse }: { trigger: ReactNode; warehouse?: WarehouseValues }) {
  return (
    <FormDialog
      trigger={trigger}
      title={warehouse ? `Edit ${warehouse.name}` : "New warehouse"}
      description={warehouse ? undefined : "A place stock is kept: a store, a godown, a van. Stock levels are tracked per warehouse; cost is one average across all of them."}
      schema={warehouseSchema}
      defaultValues={warehouse ?? { id: "", code: "", name: "", addressLine1: "", city: "", phone: "", isDefault: false }}
      action={saveWarehouse}
      successMessage={warehouse ? "Warehouse saved." : "Warehouse created."}
      submitLabel={warehouse ? "Save" : "Create warehouse"}
    >
      <TextField name="code" label="Code" required placeholder="e.g. LHR" />
      <TextField name="name" label="Name" required placeholder="e.g. Lahore godown" />
      <TextField name="addressLine1" label="Address" className="sm:col-span-2" />
      <TextField name="city" label="City" />
      <TextField name="phone" label="Phone" />
      <SwitchField name="isDefault" label="Default warehouse" description="Pre-selected on documents and stock forms." className="sm:col-span-2" />
    </FormDialog>
  );
}
