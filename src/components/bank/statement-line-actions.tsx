"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2, Link2Off, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { BankEntryDialog } from "@/components/bank/reconciliation-dialogs";
import type { Option } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/errors";
import { matchStatementLine, unmatchStatementLine } from "@/server/actions/bank";
import { reach } from "@/lib/reach";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, done: string) =>
    start(async () => {
      const r = await reach(fn());
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(done);
        router.refresh();
      }
    });
  return { pending, run };
}

export function StatementLineActions({
  line,
  candidates,
  bankAccountId,
  entryAccounts,
  canCreate,
}: {
  line: { id: string; date: string; amount: string; description: string; matched: boolean };
  candidates: Option[];
  bankAccountId: string;
  entryAccounts: Option[];
  canCreate: boolean;
}) {
  const { pending, run } = useRun();
  const [choice, setChoice] = useState(candidates[0]?.value ?? "");

  if (line.matched) {
    return (
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => unmatchStatementLine({ id: line.id }), "Unmatched.")}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Link2Off className="size-4" aria-hidden="true" />}
        Unmatch
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {candidates.length ? (
        <>
          <select aria-label="Book transaction to match" className="border-input bg-background h-8 max-w-52 rounded-md border px-2 text-xs" value={choice} onChange={(e) => setChoice(e.target.value)}>
            {candidates.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <Button variant="outline" size="sm" disabled={pending || !choice} onClick={() => run(() => matchStatementLine({ statementLineId: line.id, transactionId: choice }), "Matched.")}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
            Match
          </Button>
        </>
      ) : null}
      {canCreate && entryAccounts.length ? (
        <BankEntryDialog
          trigger={<Button variant={candidates.length ? "ghost" : "outline"} size="sm"><Plus className="size-4" aria-hidden="true" />Record</Button>}
          bankAccountId={bankAccountId}
          accounts={entryAccounts}
          defaults={{ statementLineId: line.id, date: line.date, amount: line.amount, description: line.description }}
        />
      ) : null}
    </div>
  );
}
