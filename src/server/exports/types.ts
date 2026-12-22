import "server-only";

import type { SearchParams } from "@/lib/list-params";
import type { Module } from "@/lib/permissions";
import type { TenantContext } from "@/server/tenant";

export type ExportCell = string | number | null;

export interface ExportColumn {
  key: string;
  header: string;
  /** Right-aligned numeric column in Excel. Values are still exact strings. */
  numeric?: boolean;
}

export interface Exporter {
  module: Module;
  /** Sheet title and file name stem. */
  title: string;
  columns: ExportColumn[];
  /** Every row matching the same filters the list page applies (no paging). */
  rows: (ctx: TenantContext, sp: SearchParams) => Promise<Record<string, ExportCell>[]>;
}

/** Hard ceiling so one export cannot exhaust a function's memory. */
export const EXPORT_LIMIT = 50_000;
