"use client";

import { useFormContext } from "react-hook-form";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { ImageUpload } from "@/components/forms/file-upload";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { ITEM_TYPES, ITEM_TYPE_LABELS, type ItemInput, itemSchema } from "@/lib/validations/items";
import { createItem, updateItem } from "@/server/actions/items";

export interface ItemFormOptions {
  categories: Option[];
  units: Option[];
  taxRates: Option[];
  incomeAccounts: Option[];
  expenseAccounts: Option[];
  inventoryAccounts: Option[];
  warehouses: { id: string; name: string }[];
  nextSku: string | null;
}

function ImageField() {
  const { watch, setValue } = useFormContext<ItemInput>();
  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-medium">Image</p>
      <ImageUpload kind="item-image" label="Item image" value={watch("imageUrl")} onChange={(url) => setValue("imageUrl", url, { shouldDirty: true })} />
      <p className="text-muted-foreground text-xs">Use a picture under 4 MB: PNG, JPG or WebP.</p>
    </div>
  );
}

function StockSections({ options, isNew }: { options: ItemFormOptions; isNew: boolean }) {
  const { watch } = useFormContext<ItemInput>();
  if (watch("type") !== "INVENTORY") return null;
  return (
    <>
      <FormSection title="Stock" description="Stock items are costed at weighted average and tracked per warehouse.">
        <MoneyField name="reorderLevel" label="Reorder level" description="Flagged as low stock at or below this quantity." />
        <SelectField name="inventoryAccountId" label="Inventory account" allowEmpty emptyLabel="Inventory Asset (default)" options={options.inventoryAccounts} />
      </FormSection>
      {isNew ? (
        <FormSection
          title="Opening stock"
          description="What you hold today in each warehouse. It posts Dr Inventory / Cr Opening Balance Equity. After saving, change stock with adjustments."
        >
          <DateField name="openingDate" label="As at" />
          <div className="sm:col-span-2 space-y-2">
            {options.warehouses.map((w, i) => (
              <div key={w.id} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
                <p className="text-sm font-medium">{w.name}</p>
                <MoneyField name={`opening.${i}.quantity`} label={`${w.name} quantity`} placeholder="0" />
                <MoneyField name={`opening.${i}.unitCost`} label={`${w.name} unit cost`} placeholder="Purchase price" />
              </div>
            ))}
          </div>
        </FormSection>
      ) : null}
    </>
  );
}

export function ItemForm({ defaults, options }: { defaults: ItemInput; options: ItemFormOptions }) {
  const isNew = !defaults.id;
  const { form, onSubmit, formError } = useActionForm({
    schema: itemSchema,
    defaultValues: defaults,
    action: isNew ? createItem : updateItem,
    successMessage: isNew ? "Item added." : "Changes saved.",
    redirectTo: (data) => `/items/${data.id}`,
  });

  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel={isNew ? "Save item" : "Save changes"} cancelHref={isNew ? "/items" : `/items/${defaults.id}`}>
      <FormSection title="Item">
        <SelectField name="type" label="Type" options={ITEM_TYPES.map((t) => ({ value: t, label: ITEM_TYPE_LABELS[t] }))} />
        <TextField name="name" label="Name" required />
        <TextField name="sku" label="SKU" placeholder={options.nextSku ?? undefined} description={isNew ? "Leave blank to number automatically." : undefined} />
        <TextField name="barcode" label="Barcode" />
        <ComboboxField name="categoryId" label="Category" allowEmpty options={options.categories} placeholder="None" />
        <SelectField name="unitId" label="Unit" allowEmpty emptyLabel="No unit" options={options.units} />
        <TextareaField name="description" label="Description" rows={2} className="sm:col-span-2" description="Printed on documents under the item name." />
        <ImageField />
      </FormSection>
      <FormSection title="Selling">
        <MoneyField name="salePrice" label="Sale price" />
        <SelectField name="salesTaxRateId" label="Sales tax" allowEmpty emptyLabel="No tax" options={options.taxRates} />
        <SelectField name="incomeAccountId" label="Income account" allowEmpty emptyLabel="Sales Revenue (default)" options={options.incomeAccounts} className="sm:col-span-2" />
      </FormSection>
      <FormSection title="Buying">
        <MoneyField name="purchasePrice" label="Purchase price" />
        <SelectField name="purchaseTaxRateId" label="Purchase tax" allowEmpty emptyLabel="No tax" options={options.taxRates} />
        <SelectField
          name="expenseAccountId"
          label="Expense / cost account"
          allowEmpty
          emptyLabel="Cost of Goods Sold (default)"
          options={options.expenseAccounts}
          className="sm:col-span-2"
          description="Stock items post cost of sales here; other items post their purchase cost here."
        />
      </FormSection>
      <StockSections options={options} isNew={isNew} />
    </FormShell>
  );
}
