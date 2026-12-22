"use client";

import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ResendVerification({ email }: { email: string }) {
  const [sending, setSending] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);

  const cooledDown = sentAt === null || Date.now() - sentAt > 60_000;

  async function handleClick() {
    setSending(true);
    const { error } = await authClient.sendVerificationEmail({
      email,
      callbackURL: "/home",
    });
    setSending(false);

    if (error) {
      toast.error(error.message ?? "Could not send the email. Please try again.");
      return;
    }

    setSentAt(Date.now());
    toast.success(`Verification email sent to ${email}.`);
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      onClick={handleClick}
      disabled={sending || !cooledDown}
    >
      {sending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Sending…
        </>
      ) : (
        <>
          <Send className="size-4" aria-hidden="true" />
          {cooledDown ? "Resend verification email" : "Sent — check your inbox"}
        </>
      )}
    </Button>
  );
}
