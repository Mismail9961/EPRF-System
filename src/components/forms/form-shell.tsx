"use client";

import { type ReactNode, useEffect } from "react";
import Link from "next/link";
import { type FieldValues, FormProvider, type UseFormReturn } from "react-hook-form";
import { AlertCircle, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Every create/edit page: the form, an inline error banner, and a sticky save
 * bar so the primary action is reachable on long forms. Warns before leaving
 * with unsaved changes.
 */
export function FormShell<T extends FieldValues>({
  form,
  onSubmit,
  formError,
  submitLabel = "Save",
  cancelHref,
  children,
  secondaryActions,
  className,
}: {
  form: UseFormReturn<T, unknown, FieldValues>;
  onSubmit: (e?: React.BaseSyntheticEvent) => Promise<void>;
  formError?: string | null;
  submitLabel?: string;
  cancelHref?: string;
  children: ReactNode;
  secondaryActions?: ReactNode;
  className?: string;
}) {
  const { isDirty, isSubmitting } = form.formState;
  useUnsavedChangesWarning(isDirty && !isSubmitting);

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className={cn("space-y-6", className)}>
        {formError ? (
          <div
            role="alert"
            className="border-destructive/40 bg-destructive/5 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        ) : null}

        {children}

        <div className="bg-background/90 supports-[backdrop-filter]:bg-background/75 sticky bottom-0 z-30 -mx-4 border-t backdrop-blur sm:-mx-6">
          <div className="flex items-center justify-end gap-2 px-4 py-3 sm:px-6">
            {isDirty ? (
              <span className="text-muted-foreground mr-auto hidden text-sm sm:inline">Unsaved changes</span>
            ) : null}
            {secondaryActions}
            {cancelHref ? (
              <Button asChild type="button" variant="outline">
                <Link href={cancelHref}>Cancel</Link>
              </Button>
            ) : null}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {submitLabel}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

export function useUnsavedChangesWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active]);
}

/** A titled group of fields inside a form. */
export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("bg-card rounded-xl border", className)}>
      <div className="border-b px-5 py-4">
        <h2 className="font-semibold">{title}</h2>
        {description ? <p className="text-muted-foreground mt-0.5 text-sm">{description}</p> : null}
      </div>
      <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}
