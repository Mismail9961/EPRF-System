"use client";

import { type ReactNode, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/errors";
import { reach } from "@/lib/reach";
import { deleteCompanyAction, deleteUserAction } from "@/server/actions/admin";

/** A destructive dialog that only enables its button once `expected` is typed exactly (PLAN.md D48). */
function TypeToConfirm({
  trigger,
  title,
  children,
  expected,
  confirmLabel,
  extra,
  run,
}: {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
  expected: string;
  confirmLabel: string;
  extra?: ReactNode;
  run: (typed: string) => Promise<ActionResult<unknown>>;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const matches = typed.trim() === expected.trim();

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await reach(run(typed.trim()));
      if (!r.ok) {
        setError(Object.values(r.fieldErrors ?? {})[0]?.[0] ?? r.error);
        return;
      }
      setOpen(false);
      setTyped("");
    });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        setOpen(o);
        setTyped("");
        setError(null);
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm">{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {extra}
        <div className="space-y-1.5">
          <Label htmlFor="type-to-confirm">
            Type <span className="font-mono font-semibold">{expected}</span> to confirm
          </Label>
          <Input id="type-to-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={error ? true : undefined} />
          {error ? <p className="text-destructive text-sm" role="alert">{error}</p> : null}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending || !matches} onClick={submit}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface CompanyDeletionSummary {
  id: string;
  name: string;
  documents: number;
  journalEntries: number;
  parties: number;
  items: number;
  members: number;
  liveInvoices: number;
  waiting: number;
  orphans: { id: string; name: string; email: string; admin: boolean }[];
}

export function DeleteCompanyButton({ company, selfUserId }: { company: CompanyDeletionSummary; selfUserId: string | null }) {
  const router = useRouter();
  const deletable = company.orphans.filter((u) => !u.admin && u.id !== selfUserId);
  const [alsoUsers, setAlsoUsers] = useState(deletable.length > 0);
  const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

  return (
    <TypeToConfirm
      trigger={
        <Button type="button" variant="destructive">
          <Trash2 className="size-4" aria-hidden="true" />
          Delete company
        </Button>
      }
      title={`Delete ${company.name}?`}
      expected={company.name}
      confirmLabel="Delete company for good"
      run={async (typed) => {
        const r = await deleteCompanyAction({ id: company.id, confirmName: typed, deleteOrphanedUsers: alsoUsers && deletable.length > 0 });
        if (r.ok) {
          toast.success(`${company.name} was deleted${r.data.deletedUsers > 0 ? `, with ${n(r.data.deletedUsers, "user")} left with no company` : ""}.`);
          router.push("/admin/companies");
          router.refresh();
        }
        return r;
      }}
      extra={
        deletable.length > 0 ? (
          <div className="flex items-start gap-2 rounded-md border p-3">
            <Checkbox id="also-users" checked={alsoUsers} onCheckedChange={(v) => setAlsoUsers(v === true)} />
            <Label htmlFor="also-users" className="block text-sm leading-snug font-normal">
              Also delete {deletable.length === 1 ? "this login, which belongs" : `these ${deletable.length} logins, which belong`} to no other company and would have no access:
              <span className="text-muted-foreground mt-1 block text-xs">{deletable.map((u) => u.email).join(", ")}</span>
            </Label>
          </div>
        ) : null
      }
    >
      <p>
        This removes the company and everything in it from Ledgerly: {n(company.documents, "document")}, {n(company.journalEntries, "journal entry", "journal entries")}, {n(company.parties, "customer or supplier", "customers and suppliers")},{" "}
        {n(company.items, "item")}, its settings, FBR tokens, audit trail and uploaded files. {n(company.members, "member")} lose access. It cannot be undone.
      </p>
      {company.liveInvoices > 0 ? (
        <p className="text-destructive font-medium">
          {n(company.liveInvoices, "invoice")} {company.liveInvoices === 1 ? "was" : "were"} reported to FBR in production. FBR keeps its copy, but the business must keep its own records for the legal period: make sure it has exported them first.
        </p>
      ) : null}
      {company.waiting > 0 ? <p className="text-destructive font-medium">{n(company.waiting, "invoice")} {company.waiting === 1 ? "is" : "are"} still waiting to reach FBR and will never be sent.</p> : null}
    </TypeToConfirm>
  );
}

export function DeleteUserButton({ user }: { user: { id: string; name: string; email: string } }) {
  const router = useRouter();
  return (
    <TypeToConfirm
      trigger={
        <Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" aria-label={`Delete ${user.email}`}>
          <Trash2 className="size-4" aria-hidden="true" />
          Delete
        </Button>
      }
      title={`Delete ${user.name}'s login?`}
      expected={user.email}
      confirmLabel="Delete login"
      run={async (typed) => {
        const r = await deleteUserAction({ id: user.id, confirmEmail: typed });
        if (r.ok) {
          toast.success(`${user.email} was deleted.`);
          router.refresh();
        }
        return r;
      }}
    >
      <p>{user.email} belongs to no company, so this login has no access to anything. Deleting it signs them out everywhere and removes their password and Google sign-in. They can sign up again later with the same address.</p>
    </TypeToConfirm>
  );
}
