import "server-only";

import { auditLogExporter } from "./audit-log";
import { documentExporters } from "./documents";
import { itemsExporter } from "./items";
import { journalsExporter } from "./journals";
import { customersExporter, suppliersExporter } from "./parties";
import type { Exporter } from "./types";

/** Every list page's CSV/Excel export, keyed by the URL segment. */
export const exporters: Record<string, Exporter> = {
  "audit-log": auditLogExporter,
  journals: journalsExporter,
  customers: customersExporter,
  suppliers: suppliersExporter,
  items: itemsExporter,
  ...documentExporters,
};
