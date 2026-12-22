"use client";

import { X } from "lucide-react";

import { ConfirmAction } from "@/components/common/confirm-action";
import type { ActionResult } from "@/lib/errors";

export function RemoveApplication({ id, label, action }: { id: string; label: string; action: (input: { id: string }) => Promise<ActionResult<{ id: string }>> }) {
  return (
    <ConfirmAction
      label=""
      icon={<X className="size-4" aria-hidden="true" />}
      ariaLabel={`Remove ${label}`}
      variant="ghost"
      size="icon-sm"
      title={`Remove ${label}?`}
      description="The invoice is open again for this amount and the credit can be used elsewhere."
      confirmLabel="Remove"
      action={action}
      input={{ id }}
      successMessage="Application removed."
    />
  );
}
