import type { Metadata } from "next";
import { Download } from "lucide-react";

import { Panel } from "@/components/common/display";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Data export" };

export default async function DataExportPage() {
  const ctx = await requirePagePermission("settings", "view");
  const allowed = can(ctx.permissions, "settings", "edit");

  return (
    <Panel title="Export all data">
      <div className="space-y-4 text-sm">
        <p>
          Download everything {ctx.organizationName} has in Ledgerly as one Excel workbook: chart of accounts, every journal
          entry and line, customers, suppliers, items, documents, payments, bank, inventory, payroll, jobs and the audit log,
          one sheet each. Passwords and other companies&apos; data are never included.
        </p>
        <p className="text-muted-foreground">The export is recorded in the audit log. Large companies can take up to a minute.</p>
        {allowed ? (
          <Button asChild>
            <a href="/api/settings/data-export" download>
              <Download className="size-4" aria-hidden="true" />
              Download workbook
            </a>
          </Button>
        ) : (
          <p className="text-muted-foreground">Only owners and admins can export all data.</p>
        )}
      </div>
    </Panel>
  );
}
