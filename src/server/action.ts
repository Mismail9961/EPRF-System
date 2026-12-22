import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { type ActionResult, actionError } from "@/lib/errors";
import type { Action, Module } from "@/lib/permissions";
import { type TenantContext, requirePermission } from "@/server/tenant";

/**
 * Non-negotiable #6, built in: every server action
 *   1. Zod-parses its input,
 *   2. then calls `requirePermission`,
 *   3. then does the work (which records its own audit entry inside the
 *      same transaction as the change).
 *
 * Wrap each exported action in a "use server" module:
 *
 *   export const createCustomer = defineAction(
 *     partySchema, ["customers", "create"],
 *     async (ctx, input) => createParty(ctx, input),
 *   );
 */
export function defineAction<S extends z.ZodType, R>(
  schema: S,
  permission: readonly [Module, Action],
  handler: (ctx: TenantContext, input: z.output<S>) => Promise<R>,
  options: { revalidate?: string | readonly string[] } = {},
): (input: z.input<S>) => Promise<ActionResult<R>> {
  return async (input) => {
    try {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const flat = z.flattenError(parsed.error);
        return {
          ok: false,
          error: flat.formErrors[0] ?? "Please check the highlighted fields.",
          code: "VALIDATION",
          fieldErrors: flat.fieldErrors as Record<string, string[]>,
        };
      }

      const ctx = await requirePermission(permission[0], permission[1]);
      const data = await handler(ctx, parsed.data);

      const paths = options.revalidate
        ? typeof options.revalidate === "string"
          ? [options.revalidate]
          : options.revalidate
        : [];
      for (const path of paths) revalidatePath(path);

      return { ok: true, data };
    } catch (error) {
      return actionError(error);
    }
  };
}

/** Schema for actions that only take a record id. */
export const idInput = z.object({ id: z.string().trim().min(1, "Missing id.") });

/** Schema for actions that take a list of ids (bulk actions). */
export const idsInput = z.object({
  ids: z.array(z.string().trim().min(1)).min(1, "Select at least one row.").max(500),
});
