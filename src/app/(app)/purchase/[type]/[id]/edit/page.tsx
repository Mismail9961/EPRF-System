import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { editDefaults, toFormOptions } from "@/components/documents/document-defaults";
import { DocumentForm } from "@/components/documents/document-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { configForSlug, docBasePath } from "@/lib/documents/config";
import { isAppError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { savePurchaseDocument } from "@/server/actions/purchases";
import { documentFormOptions, getDocument } from "@/server/services/documents/queries";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Edit draft" };

export default async function EditPurchaseDocumentPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  const cfg = configForSlug("PURCHASE", type);
  if (!cfg) notFound();
  const ctx = await requirePagePermission("purchase", "edit");
  const doc = await getDocument(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.status === 404) notFound();
    throw e;
  });
  if (doc.type !== cfg.type) notFound();
  if (doc.status !== "DRAFT") redirect(`${docBasePath(cfg)}/${id}`);
  const raw = await documentFormOptions(ctx, cfg);
  return (
    <PageShell>
      <PageHeader title={`Edit ${doc.number}`} description="Drafts can be changed freely until they are approved." />
      <DocumentForm defaults={editDefaults(ctx, doc)} options={toFormOptions(ctx, raw)} action={savePurchaseDocument} canApprove={can(ctx.permissions, "purchase", "approve")} />
    </PageShell>
  );
}
