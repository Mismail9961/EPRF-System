import { D } from "@/lib/money";
import type { ItemInput } from "@/lib/validations/items";
import type { itemFormOptions } from "@/server/services/items";

import type { ItemFormOptions } from "./item-form";

type RawOptions = Awaited<ReturnType<typeof itemFormOptions>>;

export function toFormOptions(o: RawOptions): ItemFormOptions {
  const acct = (a: { id: string; code: string; name: string }) => ({ value: a.id, label: `${a.code} ${a.name}` });
  return {
    categories: o.categories.map((c) => ({ value: c.id, label: c.name })),
    units: o.units.map((u) => ({ value: u.id, label: `${u.name} (${u.symbol})` })),
    taxRates: o.taxRates.map((t) => ({ value: t.id, label: t.name })),
    incomeAccounts: o.accounts.filter((a) => a.type === "INCOME").map(acct),
    expenseAccounts: o.accounts.filter((a) => a.type === "EXPENSE").map(acct),
    inventoryAccounts: o.accounts.filter((a) => a.type === "ASSET" && a.subType === "INVENTORY").map(acct),
    warehouses: o.warehouses,
    nextSku: o.nextSku,
    fbr: o.fbr,
  };
}

const money = (v: { toString(): string } | null | undefined) => (v && !D(v.toString()).isZero() ? D(v.toString()).toFixed(2) : "");

export function itemDefaults(
  o: RawOptions,
  today: string,
  item?: {
    id: string; type: ItemInput["type"]; name: string; sku: string; barcode: string | null; description: string | null; categoryId: string | null;
    unitId: string | null; salePrice: { toString(): string }; purchasePrice: { toString(): string }; salesTaxRateId: string | null;
    purchaseTaxRateId: string | null; incomeAccountId: string | null; expenseAccountId: string | null; inventoryAccountId: string | null;
    reorderLevel: { toString(): string }; imageUrl: string | null;
    hsCode: string | null; fbrUom: string | null; fbrSaleType: string | null; sroScheduleNo: string | null; sroItemSerialNo: string | null; fbrRetailPrice: { toString(): string } | null;
  },
): ItemInput {
  return {
    id: item?.id ?? "",
    type: item?.type ?? "INVENTORY",
    name: item?.name ?? "",
    sku: item?.sku ?? "",
    barcode: item?.barcode ?? "",
    description: item?.description ?? "",
    categoryId: item?.categoryId ?? "",
    unitId: item?.unitId ?? "",
    salePrice: money(item?.salePrice),
    purchasePrice: money(item?.purchasePrice),
    salesTaxRateId: item ? (item.salesTaxRateId ?? "") : (o.taxRates.find((t) => t.isDefault)?.id ?? ""),
    purchaseTaxRateId: item ? (item.purchaseTaxRateId ?? "") : (o.taxRates.find((t) => t.isDefault)?.id ?? ""),
    incomeAccountId: item?.incomeAccountId ?? "",
    expenseAccountId: item?.expenseAccountId ?? "",
    inventoryAccountId: item?.inventoryAccountId ?? "",
    reorderLevel: item && !D(item.reorderLevel.toString()).isZero() ? D(item.reorderLevel.toString()).toString() : "",
    imageUrl: item?.imageUrl ?? "",
    openingDate: today,
    opening: item ? [] : o.warehouses.map((w) => ({ warehouseId: w.id, quantity: "", unitCost: "" })),
    hsCode: item?.hsCode ?? "",
    fbrUom: item?.fbrUom ?? "",
    fbrSaleType: item?.fbrSaleType ?? "",
    sroScheduleNo: item?.sroScheduleNo ?? "",
    sroItemSerialNo: item?.sroItemSerialNo ?? "",
    fbrRetailPrice: item?.fbrRetailPrice ? D(item.fbrRetailPrice.toString()).toString() : "",
  };
}
