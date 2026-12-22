import type { Metadata } from "next";
import { Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel } from "@/components/common/display";
import { AddExchangeRate } from "@/components/settings/currency-dialogs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { deleteExchangeRate } from "@/server/actions/settings";
import { listExchangeRates } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Currencies" };

export default async function CurrenciesPage() {
  const ctx = await requirePagePermission("settings", "view");
  const rates = await listExchangeRates(ctx);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "settings", "edit");

  return (
    <Panel
      title={`Exchange rates to ${ctx.baseCurrency}`}
      actions={canEdit ? <AddExchangeRate baseCurrency={ctx.baseCurrency} /> : null}
      bodyClassName="p-0"
    >
      {rates.length === 0 ? (
        <p className="text-muted-foreground px-5 py-10 text-center text-sm">
          No rates yet. Add one before raising a document in a foreign currency; without a rate, documents post at 1:1.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rates.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{f.date(r.date)}</TableCell>
                <TableCell>1 {r.fromCurrency} = {r.toCurrency}</TableCell>
                <TableCell className="tabular text-right">{r.rate.toFixed(4)}</TableCell>
                <TableCell>
                  {canEdit ? (
                    <ConfirmAction
                      label=""
                      icon={<Trash2 className="size-4" aria-hidden="true" />}
                      ariaLabel={`Delete ${r.fromCurrency} rate`}
                      variant="ghost"
                      size="icon-sm"
                      destructive
                      title="Delete this rate?"
                      description="Documents already posted keep the rate they were posted at."
                      confirmLabel="Delete"
                      action={deleteExchangeRate}
                      input={{ id: r.id }}
                      successMessage="Rate deleted."
                    />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
