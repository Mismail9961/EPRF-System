import "server-only";

import { auditLogExporter } from "./audit-log";
import { paymentsMadeExporter, paymentsReceivedExporter, transfersExporter } from "./bank";
import { documentExporters } from "./documents";
import { expensesExporter } from "./expenses";
import { stockLedgerExporter, stockOnHandExporter } from "./inventory";
import { itemsExporter } from "./items";
import { journalsExporter } from "./journals";
import { customersExporter, suppliersExporter } from "./parties";
import { jobsExporter } from "./jobs";
import { employeesExporter, payrollRegisterExporter } from "./payroll";
import type { Exporter } from "./types";

/** Every list page's CSV/Excel export, keyed by the URL segment. */
export const exporters: Record<string, Exporter> = {
  "audit-log": auditLogExporter,
  journals: journalsExporter,
  customers: customersExporter,
  suppliers: suppliersExporter,
  items: itemsExporter,
  expenses: expensesExporter,
  "payments-received": paymentsReceivedExporter,
  "payments-made": paymentsMadeExporter,
  transfers: transfersExporter,
  "stock-on-hand": stockOnHandExporter,
  "stock-ledger": stockLedgerExporter,
  jobs: jobsExporter,
  employees: employeesExporter,
  "payroll-register": payrollRegisterExporter,
  ...documentExporters,
};
