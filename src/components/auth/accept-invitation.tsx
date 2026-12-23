"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { acceptInvitationAction } from "@/server/actions/invitations";

import { FormError } from "./form-error";
import { reach } from "@/lib/reach";

export function AcceptInvitationButton({ invitationId, company }: { invitationId: string; company: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <FormError message={error} />
      <Button
        className="w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await reach(acceptInvitationAction({ invitationId }));
            if (!result.ok) {
              setError(result.error);
              return;
            }
            router.push("/home");
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Join {company}
      </Button>
    </div>
  );
}
