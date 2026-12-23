import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { newDocumentDefaults, toFormOptions } from "@/components/documents/document-defaults";
import { DocumentForm } from "@/components/documents/document-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { configForSlug } from "@/lib/documents/config";
import { can } from "@/lib/permissions";
import { savePurchaseDocument } from "@/server/actions/purchases";
import { documentFormOptions } from "@/server/services/documents/queries";
import { requirePagePermission } from "@/server/tenant";

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }): Promise<Metadata> {
  const cfg = configForSlug("PURCHASE", (await params).type);
  return { title: cfg ? `New ${cfg.one.toLowerCase()}` : "Purchases" };
}

export default async function NewPurchaseDocumentPage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<{ from?: string; duplicate?: string; party?: string }> }) {
  const cfg = configForSlug("PURCHASE", (await params).type);
  if (!cfg) notFound();
  const ctx = await requirePagePermission("purchase", "create");
  const raw = await documentFormOptions(ctx, cfg);
  const { defaults, source } = await newDocumentDefaults(ctx, cfg, raw, await searchParams);

  return (
    <PageShell>
      <PageHeader
        title={`New ${cfg.one.toLowerCase()}`}
        description={source ? `From ${source.label.toLowerCase()} ${source.number}. Quantities default to what is still open.` : cfg.blurb}
      />
      {source?.nothingOpen ? (
        <div role="status" className="rounded-lg border px-4 py-3 text-sm">Everything on {source.number} has already been carried forward, so there is nothing left to convert.</div>
      ) : (
        <DocumentForm defaults={defaults} options={toFormOptions(ctx, raw)} action={savePurchaseDocument} canApprove={can(ctx.permissions, "purchase", "approve")} />
      )}
    </PageShell>
  );
}
