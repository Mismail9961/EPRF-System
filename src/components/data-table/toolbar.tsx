"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Download, Loader2, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useUrlState } from "./use-url-state";

export type FilterDef =
  | {
      kind: "select";
      /** searchParams key, e.g. "status" or "party". */
      param: string;
      label: string;
      options: { value: string; label: string }[];
    }
  | { kind: "dateRange"; label?: string };

const ALL = "__all";

export function DataTableToolbar({
  searchPlaceholder = "Search",
  filters,
  exportEntity,
  extra,
}: {
  searchPlaceholder?: string;
  filters: FilterDef[];
  exportEntity?: string;
  extra?: ReactNode;
}) {
  const url = useUrlState();
  const [q, setQ] = useState(url.get("q"));
  const first = useRef(true);

  // Debounce search typing into the URL.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      if (q !== url.get("q")) url.set({ q });
    }, 300);
    return () => clearTimeout(t);
  }, [q, url]);

  const hasFilters =
    !!url.get("q") ||
    filters.some((f) => (f.kind === "select" ? !!url.get(f.param) : !!url.get("from") || !!url.get("to")));

  function clearAll() {
    const reset: Record<string, string> = { q: "", from: "", to: "" };
    for (const f of filters) if (f.kind === "select") reset[f.param] = "";
    setQ("");
    url.set(reset);
  }

  const exportQuery = new URLSearchParams(url.query);
  exportQuery.delete("page");
  exportQuery.delete("pageSize");

  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-64">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="pl-8"
          />
          {url.pending ? (
            <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" aria-hidden="true" />
          ) : null}
        </div>

        {filters.map((f) =>
          f.kind === "select" ? (
            <Select
              key={f.param}
              value={url.get(f.param) || ALL}
              onValueChange={(v) => url.set({ [f.param]: v === ALL ? "" : v })}
            >
              <SelectTrigger className="sm:w-44" aria-label={f.label}>
                <SelectValue placeholder={f.label} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All {f.label.toLowerCase()}</SelectItem>
                {f.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div key="dateRange" className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="From date"
                value={url.get("from")}
                onChange={(e) => url.set({ from: e.target.value })}
                className="sm:w-[9.5rem]"
              />
              <span className="text-muted-foreground text-sm">to</span>
              <Input
                type="date"
                aria-label="To date"
                value={url.get("to")}
                onChange={(e) => url.set({ to: e.target.value })}
                className="sm:w-[9.5rem]"
              />
            </div>
          ),
        )}

        {hasFilters ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
            <X className="size-4" aria-hidden="true" />
            Clear
          </Button>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        {extra}
        {exportEntity ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Download className="size-4" aria-hidden="true" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <a href={`/api/export/${exportEntity}?format=csv&${exportQuery.toString()}`}>CSV</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={`/api/export/${exportEntity}?format=xlsx&${exportQuery.toString()}`}>Excel</a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}
