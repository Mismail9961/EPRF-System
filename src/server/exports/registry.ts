import "server-only";

import { auditLogExporter } from "./audit-log";
import type { Exporter } from "./types";

/** Every list page's CSV/Excel export, keyed by the URL segment. */
export const exporters: Record<string, Exporter> = {
  "audit-log": auditLogExporter,
};
