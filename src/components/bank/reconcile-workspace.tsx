"use client";

import { useMemo, useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import { formatDate } from "@/lib/dates";
import { D, formatMoney } from "@/lib/money";
import { setCleared } from "@/server/actions/bank";
import { reach } from "@/lib/reach";

export interface WorkspaceTxn {
  id: string;
  date: string;
  description: string;
  reference: string;
  amount: string;
  ticked: boolean;
}

interface Props {
  reconciliationId: string;
  editable: boolean;
  transactions: WorkspaceTxn[];
  opening: string;
  statementBalance: string;
  currency: string;
  decimals: number;
  dateFormat: string;
}

/**
 * Tick what is on the statement. Each tick is saved at once, so a long
 * reconciliation survives a closed tab; the totals update before the server
 * answers.
 */
export function ReconcileWorkspace({ reconciliationId, editable, transactions, opening, statementBalance, currency, decimals, dateFormat }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [ticked, setTicked] = useOptimistic(new Set(transactions.filter((t) => t.ticked).map((t) => t.id)), (state: Set<string>, change: { ids: string[]; on: boolean }) => {
    const next = new Set(state);
    for (const id of change.ids) {
      if (change.on) next.add(id);
      else next.delete(id);
    }
    return next;
  });
  const fmt = (v: { toString(): string }) => formatMoney(v, { currency, decimalPlaces: decimals });

  const totals = useMemo(() => {
    let deposits = D(0);
    let withdrawals = D(0);
    for (const t of transactions) {
      if (!ticked.has(t.id)) continue;
      const a = D(t.amount);
      if (a.isNegative()) withdrawals = withdrawals.minus(a);
      else deposits = deposits.plus(a);
    }
    const cleared = D(opening).plus(deposits).minus(withdrawals);
    return { deposits, withdrawals, cleared, difference: D(statementBalance).minus(cleared) };
  }, [transactions, ticked, opening, statementBalance]);

  const toggle = (ids: string[], on: boolean) => {
    if (!editable || ids.length === 0) return;
    startTransition(async () => {
      setTicked({ ids, on });
      const result = await reach(setCleared({ reconciliationId, transactionIds: ids, cleared: on }));
      if (!result.ok) toast.error(result.error);
      router.refresh();
    });
  };

  const allOn = transactions.length > 0 && transactions.every((t) => ticked.has(t.id));
  const balanced = totals.difference.isZero();

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_18rem]">
      <section className="bg-card min-w-0 rounded-xl border" aria-label="Transactions">
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-left text-xs">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  {editable ? <Checkbox checked={allOn} onCheckedChange={(v) => toggle(transactions.filter((t) => ticked.has(t.id) !== Boolean(v)).map((t) => t.id), Boolean(v))} aria-label="Tick all" /> : null}
                </th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium">Description</th>
                <th className="px-3 py-2.5 text-right font-medium">In</th>
                <th className="px-3 py-2.5 text-right font-medium">Out</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => {
                const a = D(t.amount);
                const on = ticked.has(t.id);
                return (
                  <tr key={t.id} className={`border-b last:border-0 ${on ? "bg-success/5" : ""}`}>
                    <td className="px-3 py-2">
                      <Checkbox checked={on} disabled={!editable} onCheckedChange={(v) => toggle([t.id], Boolean(v))} aria-label={`Tick ${t.description || t.reference}`} />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDate(t.date, dateFormat)}</td>
                    <td className="px-3 py-2">
                      <div className="max-w-[12rem] truncate sm:max-w-md">{t.description || "—"}</div>
                      <div className="text-muted-foreground text-xs">{t.reference}</div>
                    </td>
                    <td className="tabular px-3 py-2 text-right whitespace-nowrap">{a.isNegative() ? "" : fmt(a)}</td>
                    <td className="tabular px-3 py-2 text-right whitespace-nowrap">{a.isNegative() ? fmt(a.negated()) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {transactions.length === 0 ? <p className="text-muted-foreground px-5 py-8 text-center text-sm">Nothing unreconciled up to the statement date.</p> : null}
      </section>
      <aside className="bg-card h-fit rounded-xl border p-5 lg:sticky lg:top-20" aria-live="polite">
        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground" title="Closing balance of the last completed reconciliation">Opening</dt><dd className="tabular whitespace-nowrap">{fmt(D(opening))}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Ticked in</dt><dd className="tabular whitespace-nowrap">{fmt(totals.deposits)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Ticked out</dt><dd className="tabular whitespace-nowrap">{fmt(totals.withdrawals)}</dd></div>
          <div className="flex justify-between border-t pt-2 font-medium"><dt>Cleared balance</dt><dd className="tabular whitespace-nowrap">{fmt(totals.cleared)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Statement balance</dt><dd className="tabular whitespace-nowrap">{fmt(D(statementBalance))}</dd></div>
          <div className={`flex justify-between border-t pt-2 text-base font-semibold ${balanced ? "text-success" : "text-destructive"}`}>
            <dt>Difference</dt>
            <dd className="tabular whitespace-nowrap">{fmt(totals.difference)}</dd>
          </div>
        </dl>
        <p className="text-muted-foreground mt-3 text-xs leading-relaxed">
          {balanced ? "Balanced. Complete the reconciliation to lock these in." : "Tick each item on the statement. Record anything the bank shows that the books do not, such as charges or interest."}
        </p>
      </aside>
    </div>
  );
}
