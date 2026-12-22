"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/errors";

export interface BulkAction {
  label: string;
  run: (input: { ids: string[] }) => Promise<ActionResult<unknown>>;
  /** Ask before running; the text explains what will happen. */
  confirm?: string;
  destructive?: boolean;
  successMessage?: string;
}

export function BulkBar({
  count,
  actions,
  pending,
  onRun,
  onClear,
}: {
  count: number;
  actions: BulkAction[];
  pending: boolean;
  onRun: (action: BulkAction) => void;
  onClear: () => void;
}) {
  const [confirming, setConfirming] = useState<BulkAction | null>(null);

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="bg-accent text-accent-foreground flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm"
    >
      <span className="font-medium">{count} selected</span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {actions.map((a) => (
          <Button
            key={a.label}
            type="button"
            size="sm"
            variant={a.destructive ? "destructive" : "outline"}
            disabled={pending}
            onClick={() => (a.confirm ? setConfirming(a) : onRun(a))}
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {a.label}
          </Button>
        ))}
        <Button type="button" size="sm" variant="ghost" onClick={onClear} aria-label="Clear selection">
          <X className="size-4" />
        </Button>
      </div>

      <AlertDialog open={!!confirming} onOpenChange={(o) => !o && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming?.label} {count} {count === 1 ? "record" : "records"}?
            </AlertDialogTitle>
            <AlertDialogDescription>{confirming?.confirm}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) onRun(confirming);
                setConfirming(null);
              }}
            >
              {confirming?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
