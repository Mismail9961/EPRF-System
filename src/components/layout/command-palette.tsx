"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { ALL_NAV_LEAVES } from "@/lib/navigation";
import { type SearchHit, globalSearch } from "@/server/actions/search";
import { cn } from "@/lib/utils";

export function CommandPalette({ permissions }: { permissions: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [isSearching, startSearch] = useTransition();

  const granted = useMemo(() => new Set(permissions), [permissions]);

  const pages = useMemo(
    () =>
      ALL_NAV_LEAVES.filter((leaf) =>
        granted.has(`${leaf.module}:${leaf.action ?? "view"}`),
      ),
    [granted],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Debounced record search; pages filter locally with no round-trip.
  useEffect(() => {
    if (query.trim().length < 2) {
      setHits([]);
      return;
    }

    const timer = setTimeout(() => {
      startSearch(async () => {
        const result = await globalSearch(query);
        setHits(result.ok ? result.data : []);
      });
    }, 220);

    return () => clearTimeout(timer);
  }, [query]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  const grouped = useMemo(() => {
    const map = new Map<string, SearchHit[]>();
    for (const hit of hits) {
      const list = map.get(hit.group) ?? [];
      list.push(hit);
      map.set(hit.group, list);
    }
    return [...map.entries()];
  }, [hits]);

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className={cn(
          "text-muted-foreground relative h-9 w-9 justify-start px-0 font-normal",
          "md:w-40 md:px-3 xl:w-56 2xl:w-72",
        )}
        aria-label="Search Ledgerly"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="hidden md:inline-flex">Search…</span>
        <kbd className="bg-muted text-muted-foreground pointer-events-none ml-auto hidden h-5 items-center gap-0.5 rounded border px-1.5 font-mono text-[10px] font-medium select-none md:inline-flex">
          <span className="text-xs">⌘</span>K
        </kbd>
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search Ledgerly"
        description="Jump to a page, customer, supplier, item or document."
        commandProps={{ shouldFilter: false }}
      >
        <CommandInput
          placeholder="Search pages, customers, items, documents…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          <CommandEmpty>
            {isSearching ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                Searching…
              </span>
            ) : query.trim().length < 2 ? (
              "Type at least two characters."
            ) : (
              "Nothing matched that search."
            )}
          </CommandEmpty>

          {(() => {
            const term = query.trim().toLowerCase();
            const matchedPages = term
              ? pages.filter(
                  (page) =>
                    page.title.toLowerCase().includes(term) ||
                    page.group?.toLowerCase().includes(term) ||
                    page.keywords?.some((keyword) => keyword.includes(term)),
                )
              : pages.slice(0, 8);

            if (matchedPages.length === 0) return null;

            return (
              <CommandGroup heading="Pages">
                {matchedPages.slice(0, 10).map((page) => (
                  <CommandItem
                    key={page.href}
                    value={page.href}
                    onSelect={() => go(page.href)}
                  >
                    <span>{page.title}</span>
                    {page.group ? (
                      <span className="text-muted-foreground ml-auto text-xs">
                        {page.group}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            );
          })()}

          {grouped.map(([group, groupHits]) => (
            <div key={group}>
              <CommandSeparator />
              <CommandGroup heading={group}>
                {groupHits.map((hit) => (
                  <CommandItem
                    key={`${group}-${hit.id}`}
                    value={`${group}-${hit.id}`}
                    onSelect={() => go(hit.href)}
                  >
                    <span>{hit.title}</span>
                    {hit.subtitle ? (
                      <span className="text-muted-foreground ml-auto truncate text-xs">
                        {hit.subtitle}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </div>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
