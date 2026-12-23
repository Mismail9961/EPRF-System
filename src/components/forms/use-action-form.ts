"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { type DefaultValues, type FieldValues, type Path, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import type { ActionResult } from "@/lib/errors";
import { reach } from "@/lib/reach";

/**
 * React Hook Form wired to a server action through the module's shared Zod
 * schema: the same schema validates here and again on the server. Server
 * field errors are mapped back onto the inputs.
 */
export function useActionForm<S extends z.ZodType<FieldValues, FieldValues>, R>({
  schema,
  defaultValues,
  action,
  successMessage,
  redirectTo,
  onSuccess,
}: {
  schema: S;
  defaultValues: DefaultValues<z.input<S>>;
  action: (input: z.input<S>) => Promise<ActionResult<R>>;
  successMessage?: string;
  redirectTo?: string | ((data: R) => string);
  onSuccess?: (data: R) => void;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema as never) as never,
    defaultValues,
    mode: "onTouched",
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const result = await reach(action(values as z.input<S>));
    if (!result.ok) {
      setFormError(result.error);
      for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
        const message = messages?.[0];
        if (message) form.setError(field as Path<z.input<S>>, { type: "server", message });
      }
      toast.error(result.error);
      return;
    }
    // Clear the dirty flag so the unsaved-changes guard lets us navigate.
    form.reset(values as never, { keepValues: true });
    if (successMessage) toast.success(successMessage);
    onSuccess?.(result.data);
    if (redirectTo) {
      router.push(typeof redirectTo === "function" ? redirectTo(result.data) : redirectTo);
    }
    router.refresh();
  });

  return { form, onSubmit, formError, setFormError };
}
