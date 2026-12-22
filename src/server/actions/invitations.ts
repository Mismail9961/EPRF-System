"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { type ActionResult, UnauthorizedError, actionError } from "@/lib/errors";
import { auth } from "@/server/auth";
import { acceptInvitation as accept } from "@/server/services/team";

const schema = z.object({ invitationId: z.string().min(1) });

/**
 * Accepting has no tenant yet, so it cannot go through defineAction: the
 * permission check is "the signed-in email is the invited one", done in the
 * service, which also writes the audit entry.
 */
export async function acceptInvitationAction(input: unknown): Promise<ActionResult<{ organizationId: string }>> {
  try {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "That invitation link is not valid." };
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) throw new UnauthorizedError();
    const data = await accept({
      invitationId: parsed.data.invitationId,
      userId: session.user.id,
      userEmail: session.user.email,
      sessionId: session.session.id,
    });
    return { ok: true, data };
  } catch (error) {
    return actionError(error);
  }
}
