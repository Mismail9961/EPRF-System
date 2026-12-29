"use client";

import { type ReactNode, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/errors";
import { reach } from "@/lib/reach";

type ButtonProps = React.ComponentProps<typeof Button>;

/**
 * A button that asks first, then runs a server action. Used for void,
 * delete, approve, post, close period — anything that is hard to undo.
 */
export function ConfirmAction<I extends object, R>({
  label,
  title,
  description,
  confirmLabel,
  action,
  input,
  successMessage,
  redirectTo,
  requireReason,
  reasonLabel = "Reason",
  variant = "outline",
  size = "default",
  destructive,
  icon,
  ariaLabel,
}: {
  label: string;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  action: (input: I) => Promise<ActionResult<R>>;
  /** Everything except `reason`, which the dialog collects when requireReason is set. */
  input: Omit<I, "reason">;
  successMessage?: string | ((data: R) => string);
  redirectTo?: string;
  /** Show a reason box (void reasons go into the audit log). */
  requireReason?: boolean;
  reasonLabel?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  destructive?: boolean;
  icon?: ReactNode;
  /** Accessible name for icon-only buttons. */
  ariaLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const result = await reach(action({ ...input, ...(requireReason ? { reason } : {}) } as I));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setOpen(false);
      setReason("");
      if (successMessage) toast.success(typeof successMessage === "function" ? successMessage(result.data) : successMessage);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant={variant} size={size} aria-label={ariaLabel}
          className={destructive ? "text-destructive hover:text-destructive" : undefined}>
          {icon}
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {requireReason ? (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason">{reasonLabel}</Label>
            <Textarea id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={pending || (requireReason && reason.trim().length < 3)}
            onClick={run}
          >
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {confirmLabel ?? label}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
