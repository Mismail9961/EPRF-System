"use client";

import { type ReactNode, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ColumnDef,
  type RowSelectionState,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ActionResult } from "@/lib/errors";
import { usePrefetchIntent } from "@/lib/use-prefetch-intent";
import { cn } from "@/lib/utils";

import { BulkBar, type BulkAction } from "./bulk-bar";
import { DataTablePagination } from "./pagination";
import { type FilterDef, DataTableToolbar } from "./toolbar";
import { useUrlState } from "./use-url-state";
import { reach } from "@/lib/reach";

export interface DataColumn {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  /** Query value for ?sort=; omit to make the column unsortable. */
  sortKey?: string;
  className?: string;
  /** How the cell shows on the phone card layout. */
  mobile?: "title" | "subtitle" | "field" | "hidden";
}

export interface DataRow {
  id: string;
  href?: string;
  cells: Record<string, ReactNode>;
  /** Row cannot be selected for bulk actions (e.g. a posted document for delete). */
  disableSelect?: boolean;
}

export interface DataTableProps {
  columns: DataColumn[];
  rows: DataRow[];
  total: number;
  page: number;
  pageSize: number;
  sort: string;
  dir: "asc" | "desc";
  searchPlaceholder?: string;
  filters?: FilterDef[];
  bulkActions?: BulkAction[];
  /** Entity key for /api/export/[entity]; omit to hide export. */
  exportEntity?: string;
  empty?: ReactNode;
  toolbarExtra?: ReactNode;
}

export type { BulkAction, FilterDef };
export type BulkActionFn = (input: { ids: string[] }) => Promise<ActionResult<unknown>>;

export function DataTable({
  columns,
  rows,
  total,
  page,
  pageSize,
  sort,
  dir,
  searchPlaceholder,
  filters = [],
  bulkActions = [],
  exportEntity,
  empty,
  toolbarExtra,
}: DataTableProps) {
  const router = useRouter();
  const url = useUrlState();
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [pending, startTransition] = useTransition();
  const selectable = bulkActions.length > 0;

  const columnDefs = useMemo<ColumnDef<DataRow>[]>(() => {
    const defs: ColumnDef<DataRow>[] = columns.map((col) => ({
      id: col.key,
      header: col.header,
      cell: ({ row }) => row.original.cells[col.key] ?? null,
    }));
    if (selectable) {
      defs.unshift({
        id: "__select",
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all rows on this page"
            checked={
              table.getIsAllPageRowsSelected()
                ? true
                : table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : false
            }
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label="Select row"
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
            onClick={(e) => e.stopPropagation()}
          />
        ),
      });
    }
    return defs;
  }, [columns, selectable]);

  const table = useReactTable({
    data: rows,
    columns: columnDefs,
    getRowId: (r) => r.id,
    getCoreRowModel: getCoreRowModel(),
    enableRowSelection: (r) => !r.original.disableSelect,
    state: { rowSelection: selection },
    onRowSelectionChange: setSelection,
    manualPagination: true,
    manualSorting: true,
  });

  const selectedIds = Object.keys(selection).filter((k) => selection[k]);

  function runBulk(action: BulkAction) {
    startTransition(async () => {
      const result = await reach(action.run({ ids: selectedIds }));
      if (result.ok) {
        toast.success(action.successMessage ?? "Done.");
        setSelection({});
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function toggleSort(key: string) {
    const nextDir = sort === key && dir === "desc" ? "asc" : "desc";
    url.set({ sort: key, dir: nextDir, page: "" });
  }

  const colByKey = new Map(columns.map((c) => [c.key, c]));
  const intent = usePrefetchIntent();
  const titleKey = columns.find((c) => c.mobile === "title")?.key ?? columns[0]?.key;
  const subtitleKey = columns.find((c) => c.mobile === "subtitle")?.key;
  // The cell that links to the record, so rows open from the keyboard too. If the title column is hidden, the first data column takes over.
  const linkKey = (cells: { column: { id: string } }[]) => (cells.find((c) => c.column.id === titleKey) ?? cells.find((c) => colByKey.has(c.column.id)))?.column.id;

  return (
    <div className="space-y-3">
      <DataTableToolbar
        searchPlaceholder={searchPlaceholder}
        filters={filters}
        exportEntity={exportEntity}
        extra={toolbarExtra}
      />

      {selectable && selectedIds.length > 0 ? (
        <BulkBar
          count={selectedIds.length}
          actions={bulkActions}
          pending={pending}
          onRun={runBulk}
          onClear={() => setSelection({})}
        />
      ) : null}

      {rows.length === 0 ? (
        (empty ?? (
          <div className="text-muted-foreground rounded-xl border border-dashed px-6 py-12 text-center text-sm">
            Nothing matches these filters.
          </div>
        ))
      ) : (
        <>
          {/* Desktop and tablet: a real table */}
          <div className="bg-card hidden overflow-hidden rounded-xl border md:block">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id} className="hover:bg-transparent">
                    {hg.headers.map((header) => {
                      const col = colByKey.get(header.column.id);
                      const sortable = !!col?.sortKey;
                      const active = sortable && sort === col?.sortKey;
                      return (
                        <TableHead
                          key={header.id}
                          className={cn(
                            header.column.id === "__select" && "w-10",
                            col?.align === "right" && "text-right",
                            col?.align === "center" && "text-center",
                            col?.className,
                          )}
                          aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                        >
                          {sortable && col?.sortKey ? (
                            <button
                              type="button"
                              onClick={() => toggleSort(col.sortKey as string)}
                              className={cn(
                                "hover:text-foreground focus-visible:ring-ring/60 -mx-1 inline-flex items-center gap-1 rounded px-1 focus-visible:ring-2 focus-visible:outline-none",
                                col.align === "right" && "flex-row-reverse",
                              )}
                            >
                              {col.header}
                              {active ? (
                                dir === "asc" ? (
                                  <ArrowUp className="size-3.5" aria-hidden="true" />
                                ) : (
                                  <ArrowDown className="size-3.5" aria-hidden="true" />
                                )
                              ) : (
                                <ArrowUpDown className="size-3.5 opacity-40" aria-hidden="true" />
                              )}
                            </button>
                          ) : (
                            flexRender(header.column.columnDef.header, header.getContext())
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() ? "selected" : undefined}
                    className={cn(row.original.href && "cursor-pointer")}
                    {...(row.original.href ? intent(row.original.href) : {})}
                    onClick={(e) => {
                      if (!row.original.href) return;
                      const target = e.target as HTMLElement;
                      if (target.closest("a,button,input,[role=checkbox],[role=menuitem]")) return;
                      router.push(row.original.href);
                    }}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const col = colByKey.get(cell.column.id);
                      return (
                        <TableCell
                          key={cell.id}
                          className={cn(
                            "tabular",
                            col?.align === "right" && "text-right",
                            col?.align === "center" && "text-center",
                            col?.className,
                          )}
                        >
                          {row.original.href && cell.column.id === linkKey(row.getVisibleCells()) ? (
                            <Link href={row.original.href} prefetch={false} className="focus-visible:ring-ring/60 rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none">
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </Link>
                          ) : (
                            flexRender(cell.column.columnDef.cell, cell.getContext())
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Phones: one card per row */}
          <ul className="space-y-2 md:hidden">
            {table.getRowModel().rows.map((row) => {
              const r = row.original;
              const fields = columns.filter(
                (c) => c.key !== titleKey && c.key !== subtitleKey && c.mobile !== "hidden",
              );
              const body = (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{titleKey ? r.cells[titleKey] : null}</div>
                      {subtitleKey ? (
                        <div className="text-muted-foreground mt-0.5 truncate text-sm">{r.cells[subtitleKey]}</div>
                      ) : null}
                    </div>
                    {selectable ? (
                      <Checkbox
                        aria-label="Select row"
                        checked={row.getIsSelected()}
                        disabled={!row.getCanSelect()}
                        onCheckedChange={(v) => row.toggleSelected(!!v)}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : null}
                  </div>
                  {fields.length > 0 ? (
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      {fields.map((c) => (
                        <div key={c.key} className="min-w-0">
                          <dt className="text-muted-foreground text-xs">{c.header}</dt>
                          <dd className="tabular truncate">{r.cells[c.key]}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </>
              );
              return (
                <li key={r.id}>
                  {r.href ? (
                    <Link
                      href={r.href}
                      className="bg-card focus-visible:ring-ring/60 block rounded-xl border p-4 focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="bg-card rounded-xl border p-4">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <DataTablePagination total={total} page={page} pageSize={pageSize} />
    </div>
  );
}
