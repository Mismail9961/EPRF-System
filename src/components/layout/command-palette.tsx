"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const load = () => import("@/components/layout/command-palette-dialog");
const CommandPaletteDialog = dynamic(load, { ssr: false });

/** The search button and its Ctrl+K shortcut. The dialog loads when the button is hovered, focused or used. */
export function CommandPalette({ permissions }: { permissions: string[] }) {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);

  function show(next: boolean) {
    setUsed(true);
    setOpen(next);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setUsed(true);
        setOpen((value) => !value);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <Button
        variant="outline"
        onClick={() => show(true)}
        onPointerEnter={load}
        onFocus={load}
        className={cn(
          "text-muted-foreground relative h-9 w-9 justify-start px-0 font-normal",
          "md:w-40 md:px-3 xl:w-56 2xl:w-72",
        )}
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="max-md:sr-only">Search…</span>
        <kbd aria-hidden="true" className="bg-muted text-muted-foreground pointer-events-none ml-auto hidden h-5 items-center gap-0.5 rounded border px-1.5 font-mono text-[10px] font-medium select-none md:inline-flex">
          <span className="text-xs">⌘</span>K
        </kbd>
      </Button>

      {used ? <CommandPaletteDialog permissions={permissions} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}
