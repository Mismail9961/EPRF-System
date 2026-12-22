"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QUICK_CREATE } from "@/lib/navigation";

export function QuickCreate({ permissions }: { permissions: string[] }) {
  const granted = useMemo(() => new Set(permissions), [permissions]);

  const grouped = useMemo(() => {
    const allowed = QUICK_CREATE.filter((entry) =>
      granted.has(`${entry.module}:create`),
    );
    const map = new Map<string, typeof allowed>();
    for (const entry of allowed) {
      map.set(entry.group, [...(map.get(entry.group) ?? []), entry]);
    }
    return [...map.entries()];
  }, [granted]);

  if (grouped.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="h-9 gap-1.5">
          <Plus className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">New</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {grouped.map(([group, entries], index) => (
          <div key={group}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel className="text-muted-foreground text-xs">
              {group}
            </DropdownMenuLabel>
            {entries.map((entry) => (
              <DropdownMenuItem key={entry.href} asChild>
                <Link href={entry.href}>
                  <entry.icon aria-hidden="true" />
                  {entry.title}
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
