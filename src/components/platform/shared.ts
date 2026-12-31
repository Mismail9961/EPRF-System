import { formatDate, formatDateTime } from "@/lib/dates";
import type { FbrStage } from "@/lib/platform";

/** The console spans companies with different date settings, so it uses one unambiguous format. */
export const fmtDate = (v: Date | null | undefined, withTime = false) => (withTime ? formatDateTime(v, "dd MMM yyyy") : formatDate(v, "dd MMM yyyy"));

export const STAGE_TONE: Record<FbrStage, "neutral" | "info" | "warning" | "success"> = {
  "not-started": "neutral",
  "token-saved": "info",
  testing: "warning",
  live: "success",
};
