"use client";

import Link from "next/link";
import { ArrowRightLeft, Ban, Check, ChevronDown, Copy, FileDown, Mail, Pencil, Trash2 } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import { TextField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { configFor, docBasePath } from "@/lib/documents/config";
import type { ActionResult } from "@/lib/errors";
import { sendDocumentSchema } from "@/lib/validations/documents";

export interface DocumentActionHandlers {
  /** `fbr`: what FBR made of it, when the company reports invoices to FBR (D43). */
  approve: (input: { id: string }) => Promise<ActionResult<{ id: string; fbr?: string | null }>>;
  voidDoc: (input: { id: string; reason: string }) => Promise<ActionResult<{ id: string }>>;
  cancel: (input: { id: string; reason: string }) => Promise<ActionResult<{ id: string }>>;
  deleteDraft: (input: { id: string }) => Promise<ActionResult<{ id: string; type: string }>>;
  send: (input: { id: string; to: string; cc: string; subject: string; message: string }) => Promise<ActionResult<{ id: string }>>;
}

function SendTrigger(props: React.ComponentProps<typeof Button>) {
  return <Button variant="outline" {...props}><Mail className="size-4" aria-hidden="true" />Email</Button>;
}

export function DocumentActions({
  doc,
  can,
  handlers,
  emailDefaults,
}: {
  doc: { id: string; type: string; number: string; status: string };
  can: { edit: boolean; create: boolean; approve: boolean; delete: boolean };
  handlers: DocumentActionHandlers;
  emailDefaults: { to: string; subject: string; message: string };
}) {
  const cfg = configFor(doc.type);
  const base = docBasePath(cfg);
  const draft = doc.status === "DRAFT";
  const dead = doc.status === "VOID" || doc.status === "CANCELLED";
  const convertible = !draft && !dead && doc.status !== "COMPLETED";
  const targets = Object.keys(cfg.targets).map((t) => configFor(t));
  const approveLabel = cfg.posts ? "Approve" : cfg.type === "QUOTATION" ? "Mark accepted" : "Confirm";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {draft && can.edit ? (
        <Button variant="outline" asChild><Link href={`${base}/${doc.id}/edit`}><Pencil className="size-4" aria-hidden="true" />Edit</Link></Button>
      ) : null}
      {draft && can.delete ? (
        <ConfirmAction
          label="Delete"
          icon={<Trash2 className="size-4" aria-hidden="true" />}
          variant="outline"
          destructive
          title={`Delete draft ${doc.number}?`}
          description="Drafts were never posted, so they are removed completely."
          confirmLabel="Delete"
          action={handlers.deleteDraft}
          input={{ id: doc.id }}
          redirectTo={base}
          successMessage="Draft deleted."
        />
      ) : null}
      <Button variant="outline" asChild>
        <a href={`/api/pdf/document/${doc.id}`} target="_blank" rel="noopener noreferrer"><FileDown className="size-4" aria-hidden="true" />PDF</a>
      </Button>
      {!draft && !dead ? (
        <FormDialog
          trigger={<SendTrigger />}
          title={`Email ${doc.number}`}
          description="Sent with the PDF attached."
          schema={sendDocumentSchema}
          defaultValues={{ id: doc.id, to: emailDefaults.to, cc: "", subject: emailDefaults.subject, message: emailDefaults.message }}
          action={handlers.send}
          submitLabel="Send"
          successMessage="Email sent."
          wide
        >
          <TextField name="to" label="To" required className="sm:col-span-2" description="Separate several addresses with commas." />
          <TextField name="cc" label="Cc" className="sm:col-span-2" />
          <TextField name="subject" label="Subject" required className="sm:col-span-2" />
          <TextareaField name="message" label="Message" rows={5} className="sm:col-span-2" />
        </FormDialog>
      ) : null}
      {can.create ? (
        <Button variant="outline" asChild><Link href={`${base}/new?duplicate=${doc.id}`}><Copy className="size-4" aria-hidden="true" />Duplicate</Link></Button>
      ) : null}
      {convertible && targets.length > 0 && can.create ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline"><ArrowRightLeft className="size-4" aria-hidden="true" />Convert<ChevronDown className="size-4" aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Create from {doc.number}</DropdownMenuLabel>
            {targets.map((t) => (
              <DropdownMenuItem key={t.type} asChild>
                <Link href={`${docBasePath(t)}/new?from=${doc.id}`}>{t.one}</Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {!draft && !dead && can.delete && cfg.posts ? (
        <ConfirmAction
          label="Void"
          icon={<Ban className="size-4" aria-hidden="true" />}
          variant="outline"
          destructive
          requireReason
          title={`Void ${doc.number}?`}
          description="A reversing journal entry is posted and any stock is put back. The document stays on record, marked void."
          confirmLabel="Void"
          action={handlers.voidDoc}
          input={{ id: doc.id }}
          successMessage={`${doc.number} voided.`}
        />
      ) : null}
      {!draft && !dead && can.edit && !cfg.posts && doc.status !== "COMPLETED" ? (
        <ConfirmAction
          label="Cancel"
          icon={<Ban className="size-4" aria-hidden="true" />}
          variant="outline"
          requireReason
          title={`Cancel ${doc.number}?`}
          description="It stays on record, marked cancelled, and can no longer be converted."
          confirmLabel={`Cancel ${cfg.one.toLowerCase()}`}
          action={handlers.cancel}
          input={{ id: doc.id }}
          successMessage={`${doc.number} cancelled.`}
        />
      ) : null}
      {draft && can.approve ? (
        <ConfirmAction
          label={approveLabel}
          icon={<Check className="size-4" aria-hidden="true" />}
          variant="default"
          title={`${approveLabel}: ${doc.number}?`}
          description={cfg.posts ? "This posts it to the ledger" + (cfg.stock ? " and moves stock" : "") + ". Afterwards it can only be voided, not edited." : "It can then be sent and converted."}
          confirmLabel={approveLabel}
          action={handlers.approve}
          input={{ id: doc.id }}
          successMessage={(data) => data.fbr ? `${doc.number} approved. ${data.fbr}` : `${doc.number} ${cfg.posts ? "approved" : "updated"}.`}
        />
      ) : null}
    </div>
  );
}
