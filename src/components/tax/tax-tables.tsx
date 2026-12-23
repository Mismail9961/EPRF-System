import Link from "next/link";
import { Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import type { Option } from "@/components/forms/fields";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { TAX_KIND_LABELS } from "@/lib/validations/tax";
import { deleteFilingPeriod, deleteTaxRate, setTaxRateActive } from "@/server/actions/tax";
import type { listFilingPeriods, listTaxRates, taxSummary } from "@/server/services/tax";

import { FilingStepDialog, TaxRateDialog } from "./tax-dialogs";

type F = ReturnType<typeof formatters>;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function SummaryTable({ s, f, from, to }: { s: Awaited<ReturnType<typeof taxSummary>>; f: F; from: string; to: string }) {
  const link = (id: string, v: ReturnType<typeof D>) =>
    v.isZero() ? <span className="text-muted-foreground">—</span> : <Link className="hover:underline" href={`/tax-center/transactions?rate=${id}&from=${from}&to=${to}`}>{f.amount(v)}</Link>;
  return (
    <Panel title="By tax rate" bodyClassName="p-0">
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rate</TableHead><TableHead className="text-right">Taxable sales</TableHead><TableHead className="text-right">Tax collected</TableHead>
              <TableHead className="text-right">Taxable purchases</TableHead><TableHead className="text-right">Tax paid</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.rows.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="text-muted-foreground py-6 text-center">No tax rates.</TableCell></TableRow>
            ) : (
              s.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.name}<span className="text-muted-foreground ml-2 text-xs">{TAX_KIND_LABELS[r.kind as keyof typeof TAX_KIND_LABELS]}</span></TableCell>
                  <TableCell className="tabular text-right">{r.taxableSales.isZero() ? "—" : f.amount(r.taxableSales)}</TableCell>
                  <TableCell className="tabular text-right">{link(r.id, r.collected)}</TableCell>
                  <TableCell className="tabular text-right">{r.taxablePurchases.isZero() ? "—" : f.amount(r.taxablePurchases)}</TableCell>
                  <TableCell className="tabular text-right">{link(r.id, r.paid)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>Sales tax / VAT</TableCell>
              <TableCell className="tabular text-right">{f.amount(s.output)}</TableCell>
              <TableCell />
              <TableCell className="tabular text-right">{f.amount(s.input)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <p className="text-muted-foreground border-t px-4 py-3 text-xs">Taxable amounts are worked back from the tax at each rate. Select a tax figure to see the transactions behind it.</p>
    </Panel>
  );
}

type Rate = Awaited<ReturnType<typeof listTaxRates>>[number];

export function RatesTable({ rates, canEdit, canDelete, liabilities, assets, defaultAccounts }: { rates: Rate[]; canEdit: boolean; canDelete: boolean; liabilities: Option[]; assets: Option[]; defaultAccounts: { output: string; input: string } }) {
  return (
    <Panel title="Tax rates" actions={canEdit ? <TaxRateDialog liabilities={liabilities} assets={assets} defaultAccounts={defaultAccounts} /> : null} bodyClassName="p-0">
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Name</TableHead><TableHead className="text-right">Rate</TableHead><TableHead>Kind</TableHead><TableHead>Collected to</TableHead><TableHead>Paid to</TableHead><TableHead className="w-40" /></TableRow>
          </TableHeader>
          <TableBody>
            {rates.map((r) => (
              <TableRow key={r.id} className={r.isActive ? undefined : "opacity-60"}>
                <TableCell className="font-medium">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {r.name}
                    {r.isDefault ? <Badge variant="secondary">Default</Badge> : null}
                    {r.isCompound ? <Badge variant="outline">Compound</Badge> : null}
                    {!r.isActive ? <StatusBadge status="INACTIVE" /> : null}
                  </span>
                </TableCell>
                <TableCell className="tabular text-right">{D(r.rate).toString()}%</TableCell>
                <TableCell>{TAX_KIND_LABELS[r.kind]}</TableCell>
                <TableCell>{r.outputAccount ? `${r.outputAccount.code} ${r.outputAccount.name}` : "—"}</TableCell>
                <TableCell>{r.inputAccount ? `${r.inputAccount.code} ${r.inputAccount.name}` : "—"}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {canEdit ? (
                    <>
                      <TaxRateDialog
                        liabilities={liabilities}
                        assets={assets}
                        rate={{ id: r.id, name: r.name, rate: D(r.rate).toString(), kind: r.kind, isCompound: r.isCompound, outputAccountId: r.outputAccountId ?? "", inputAccountId: r.inputAccountId ?? "", isDefault: r.isDefault }}
                      />
                      <ConfirmAction
                        label={r.isActive ? "Deactivate" : "Reactivate"}
                        variant="ghost"
                        size="sm"
                        title={`${r.isActive ? "Deactivate" : "Reactivate"} ${r.name}?`}
                        description={r.isActive ? "It stays on past transactions but cannot be chosen on new ones." : "It can be chosen on transactions again."}
                        action={setTaxRateActive}
                        input={{ id: r.id, isActive: !r.isActive }}
                        successMessage={r.isActive ? "Deactivated." : "Reactivated."}
                      />
                    </>
                  ) : null}
                  {canDelete ? (
                    <ConfirmAction
                      label=""
                      icon={<Trash2 className="size-4" aria-hidden="true" />}
                      ariaLabel={`Delete ${r.name}`}
                      variant="ghost"
                      size="icon-sm"
                      destructive
                      title={`Delete ${r.name}?`}
                      description="Refused if any item or transaction uses it."
                      confirmLabel="Delete"
                      action={deleteTaxRate}
                      input={{ id: r.id }}
                      successMessage="Deleted."
                    />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

type Period = Awaited<ReturnType<typeof listFilingPeriods>>[number];

export function PeriodsTable({ periods, f, today, canApprove, canDelete, actions }: { periods: Period[]; f: F; today: string; canApprove: boolean; canDelete: boolean; actions: React.ReactNode }) {
  return (
    <Panel title="Tax returns" actions={actions} bodyClassName="p-0">
      <div className="relative overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Period</TableHead><TableHead>Dates</TableHead><TableHead>Status</TableHead>
              <TableHead className="text-right">Output tax</TableHead><TableHead className="text-right">Input tax</TableHead><TableHead className="text-right">Net payable</TableHead><TableHead className="w-48" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {periods.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-muted-foreground py-6 text-center">No tax periods yet. Add one for each return you file.</TableCell></TableRow>
            ) : (
              periods.map((p) => {
                const filed = p.status !== "OPEN";
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <Link className="hover:underline" href={`/tax-center?from=${iso(p.startDate)}&to=${iso(p.endDate)}`}>{p.name}</Link>
                      {p.reference ? <span className="text-muted-foreground block text-xs">Ref {p.reference}</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{f.date(p.startDate)} to {f.date(p.endDate)}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} />
                      {p.filedAt ? <span className="text-muted-foreground block text-xs">Filed {f.date(p.filedAt)}</span> : null}
                      {p.paidAt ? <span className="text-muted-foreground block text-xs">Paid {f.date(p.paidAt)}</span> : null}
                    </TableCell>
                    <TableCell className="tabular text-right">{filed ? f.amount(p.outputTotal) : "—"}</TableCell>
                    <TableCell className="tabular text-right">{filed ? f.amount(p.inputTotal) : "—"}</TableCell>
                    <TableCell className="tabular text-right font-medium">{filed ? f.signed(p.netPayable) : "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {canApprove && p.status === "OPEN" ? <FilingStepDialog id={p.id} step="FILED" today={today} periodName={p.name} /> : null}
                      {canApprove && p.status === "FILED" ? <FilingStepDialog id={p.id} step="PAID" today={today} periodName={p.name} /> : null}
                      {canApprove && filed ? <FilingStepDialog id={p.id} step="REOPEN" today={today} periodName={p.name} /> : null}
                      {canDelete && !filed ? (
                        <ConfirmAction
                          label=""
                          icon={<Trash2 className="size-4" aria-hidden="true" />}
                          ariaLabel={`Delete ${p.name}`}
                          variant="ghost"
                          size="icon-sm"
                          destructive
                          title={`Delete ${p.name}?`}
                          description="Only the period record is removed; no transactions change."
                          confirmLabel="Delete"
                          action={deleteFilingPeriod}
                          input={{ id: p.id }}
                          successMessage="Deleted."
                        />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
