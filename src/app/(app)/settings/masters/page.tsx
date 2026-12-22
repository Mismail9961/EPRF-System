import type { Metadata } from "next";
import { Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel } from "@/components/common/display";
import { CategoryDialog, TermDialog, UnitDialog } from "@/components/settings/master-dialogs";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can } from "@/lib/permissions";
import { deleteMaster } from "@/server/actions/masters";
import { listMasters } from "@/server/services/masters";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Units, terms & categories" };

function DeleteButton({ kind, id, name }: { kind: "unit" | "term" | "category"; id: string; name: string }) {
  return (
    <ConfirmAction
      label=""
      icon={<Trash2 className="size-4" aria-hidden="true" />}
      ariaLabel={`Delete ${name}`}
      variant="ghost"
      size="icon-sm"
      destructive
      title={`Delete ${name}?`}
      description="This is refused if anything still uses it."
      confirmLabel="Delete"
      action={deleteMaster}
      input={{ kind, id }}
      successMessage="Deleted."
    />
  );
}

export default async function MastersPage() {
  const ctx = await requirePagePermission("settings", "view");
  const { units, terms, categories } = await listMasters(ctx);
  const canEdit = can(ctx.permissions, "settings", "edit");

  return (
    <>
      <Panel title="Payment terms" actions={canEdit ? <TermDialog /> : null} bodyClassName="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead className="text-right">Days</TableHead><TableHead className="text-right">Used by</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
          <TableBody>
            {terms.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium">{t.name} {t.isDefault ? <Badge variant="secondary" className="ml-2">Default</Badge> : null}</TableCell>
                <TableCell className="tabular text-right">{t.days}</TableCell>
                <TableCell className="tabular text-right">{t._count.parties}</TableCell>
                <TableCell className="text-right">{canEdit ? <><TermDialog term={t} /><DeleteButton kind="term" id={t.id} name={t.name} /></> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Panel title="Units of measure" actions={canEdit ? <UnitDialog /> : null} bodyClassName="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Symbol</TableHead><TableHead className="text-right">Items</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
          <TableBody>
            {units.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell>{u.symbol}</TableCell>
                <TableCell className="tabular text-right">{u._count.items}</TableCell>
                <TableCell className="text-right">{canEdit ? <><UnitDialog unit={u} /><DeleteButton kind="unit" id={u.id} name={u.name} /></> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Panel title="Item categories" actions={canEdit ? <CategoryDialog /> : null} bodyClassName="p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Items</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
          <TableBody>
            {categories.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell className="text-muted-foreground">{c.description ?? "—"}</TableCell>
                <TableCell className="tabular text-right">{c._count.items}</TableCell>
                <TableCell className="text-right">{canEdit ? <><CategoryDialog category={c} /><DeleteButton kind="category" id={c.id} name={c.name} /></> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </>
  );
}
