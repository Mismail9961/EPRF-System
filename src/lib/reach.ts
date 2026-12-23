import type { ActionResult } from "@/lib/errors";

export const UNREACHABLE = "Could not reach Ledgerly. Check your connection, reload the page and see whether this was saved before trying again.";

/**
 * Waits for a server action and turns a lost connection into an ordinary
 * failed result. Without it the rejection takes down the page, or says nothing.
 * The request may have arrived, so the message does not claim nothing was saved.
 */
export async function reach<T>(call: Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await call;
  } catch (error) {
    console.error("[action unreachable]", error);
    return { ok: false, error: UNREACHABLE, code: "UNREACHABLE" };
  }
}
