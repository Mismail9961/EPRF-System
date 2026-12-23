"use client";

import { type ReactNode, useState } from "react";
import { type DefaultValues, type FieldValues, FormProvider } from "react-hook-form";
import { AlertCircle, Loader2 } from "lucide-react";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/errors";

import { useActionForm } from "./use-action-form";

/** A short form in a dialog: add a rate, invite a user, edit a number series. */
export function FormDialog<S extends z.ZodType<FieldValues, FieldValues>, R>({
  trigger,
  title,
  description,
  schema,
  defaultValues,
  action,
  submitLabel = "Save",
  successMessage,
  children,
  wide,
  redirectTo,
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  schema: S;
  defaultValues: DefaultValues<z.input<S>>;
  action: (input: z.input<S>) => Promise<ActionResult<R>>;
  submitLabel?: string;
  successMessage?: string;
  children: ReactNode;
  wide?: boolean;
  /** Where to go after a successful save, e.g. the record just created. */
  redirectTo?: string | ((data: R) => string);
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, formError, setFormError } = useActionForm({
    schema,
    defaultValues,
    action,
    successMessage,
    redirectTo,
    onSuccess: () => setOpen(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          form.reset(defaultValues);
          setFormError(null);
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={wide ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <FormProvider {...form}>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {formError ? (
              <div role="alert" className="text-destructive flex items-start gap-2 text-sm">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {formError}
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {submitLabel}
              </Button>
            </DialogFooter>
          </form>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
