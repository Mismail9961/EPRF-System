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

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Search, page and page size from the URL, as the admin lists read them. */
export function adminListParams(sp: Record<string, string | string[] | undefined>, pageSizes: readonly number[]) {
  const requested = Number.parseInt(one(sp.pageSize), 10);
  return {
    get: one,
    q: one(sp.q).slice(0, 100),
    page: Math.max(1, Number.parseInt(one(sp.page), 10) || 1),
    pageSize: pageSizes.includes(requested) ? requested : (pageSizes[0] ?? 25),
  };
}
