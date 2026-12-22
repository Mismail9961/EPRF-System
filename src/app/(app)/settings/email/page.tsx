import type { Metadata } from "next";
import { CheckCircle2, CircleAlert } from "lucide-react";

import { DetailList, Panel } from "@/components/common/display";
import { TestEmailDialog } from "@/components/settings/test-email";
import { can } from "@/lib/permissions";
import { emailStatus } from "@/server/services/email";
import { getOrganization } from "@/server/services/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Email" };

export default async function EmailSettingsPage() {
  const ctx = await requirePagePermission("settings", "view");
  const org = await getOrganization(ctx);
  const status = emailStatus();

  return (
    <Panel title="Email delivery" actions={can(ctx.permissions, "settings", "edit") ? <TestEmailDialog defaultTo={ctx.userEmail} /> : null}>
      <div className="space-y-5">
        <div className="flex items-start gap-3 text-sm">
          {status.configured ? (
            <CheckCircle2 className="text-success mt-0.5 size-5 shrink-0" aria-hidden="true" />
          ) : (
            <CircleAlert className="text-warning mt-0.5 size-5 shrink-0" aria-hidden="true" />
          )}
          <p>
            {status.configured
              ? "Email delivery is on. Invoices, statements, payslips and invitations are sent through Resend."
              : "Email delivery is off: no RESEND_API_KEY is set on the server, so messages are written to the server log instead of being sent. Add the key and EMAIL_FROM to the environment to turn delivery on."}
          </p>
        </div>
        <DetailList
          items={[
            { label: "Sent from", value: status.from },
            { label: "Replies go to", value: org.email ?? "Set a company email in Company profile" },
            { label: "Company name on emails", value: org.name },
          ]}
        />
      </div>
    </Panel>
  );
}
