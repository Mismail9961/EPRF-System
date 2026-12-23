import type { Module } from "@/lib/permissions";

/** What a report can be narrowed by, besides its dates. */
export type ReportFilter = "account" | "customer" | "supplier" | "item" | "warehouse" | "compare";

export interface ReportMeta {
  slug: string;
  title: string;
  description: string;
  group: ReportGroup;
  /** Needed as well as reports:view, so a report never shows more than its module would. */
  module: Module;
  /** range: from and to. asAt: balances at the end of one day. now: current state only. */
  period: "range" | "asAt" | "now";
  filters?: ReportFilter[];
}

export const REPORT_GROUPS = ["Financial", "Receivables and payables", "Sales and purchases", "Inventory", "Payroll", "Tax", "Jobs"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const REPORTS: readonly ReportMeta[] = [
  { slug: "profit-and-loss", title: "Profit and Loss", description: "Income, cost of sales, expenses and what is left.", group: "Financial", module: "reports", period: "range", filters: ["compare"] },
  { slug: "balance-sheet", title: "Balance Sheet", description: "What the company owns and owes, and the owners' share.", group: "Financial", module: "reports", period: "asAt" },
  { slug: "cash-flow", title: "Cash Flow", description: "Where cash and bank money came from and went.", group: "Financial", module: "reports", period: "range" },
  { slug: "trial-balance", title: "Trial Balance", description: "Every account's debit or credit balance; the two sides must agree.", group: "Financial", module: "accounts", period: "asAt" },
  { slug: "general-ledger", title: "General Ledger", description: "Every posting, account by account, with running balances.", group: "Financial", module: "accounts", period: "range", filters: ["account"] },
  { slug: "day-book", title: "Day Book", description: "Every journal entry in date order.", group: "Financial", module: "accounts", period: "range" },
  { slug: "expense-analysis", title: "Expense Analysis", description: "Spending by account, largest first, against the period before.", group: "Financial", module: "reports", period: "range" },
  { slug: "receivable-aging", title: "Receivable Aging", description: "What customers owe, by how late it is.", group: "Receivables and payables", module: "customers", period: "asAt" },
  { slug: "payable-aging", title: "Payable Aging", description: "What you owe suppliers, by how late it is.", group: "Receivables and payables", module: "suppliers", period: "asAt" },
  { slug: "customer-balances", title: "Customer Balances", description: "Opening, invoiced, received and closing per customer.", group: "Receivables and payables", module: "customers", period: "range" },
  { slug: "supplier-balances", title: "Supplier Balances", description: "Opening, billed, paid and closing per supplier.", group: "Receivables and payables", module: "suppliers", period: "range" },
  { slug: "sales-by-customer", title: "Sales by Customer", description: "Revenue, returns, cost and gross profit per customer.", group: "Sales and purchases", module: "sales", period: "range" },
  { slug: "sales-by-item", title: "Sales by Item", description: "Quantity, revenue, cost and gross profit per item.", group: "Sales and purchases", module: "sales", period: "range", filters: ["customer"] },
  { slug: "purchases-by-supplier", title: "Purchases by Supplier", description: "Billed before tax, tax and total per supplier.", group: "Sales and purchases", module: "purchase", period: "range" },
  { slug: "purchases-by-item", title: "Purchases by Item", description: "Quantity, cost and average price per item.", group: "Sales and purchases", module: "purchase", period: "range", filters: ["supplier"] },
  { slug: "stock-summary", title: "Stock Summary", description: "Opening, received, issued and closing quantity and value per item.", group: "Inventory", module: "inventory", period: "range", filters: ["warehouse"] },
  { slug: "stock-valuation", title: "Stock Valuation", description: "Stock at weighted-average cost on any date, checked against the ledger.", group: "Inventory", module: "inventory", period: "asAt" },
  { slug: "stock-movement", title: "Stock Movement", description: "Every receipt, issue, transfer and adjustment.", group: "Inventory", module: "inventory", period: "range", filters: ["item", "warehouse"] },
  { slug: "low-stock", title: "Low Stock", description: "Items at or below their reorder level now.", group: "Inventory", module: "inventory", period: "now" },
  { slug: "payroll-summary", title: "Payroll Summary", description: "Gross pay, deductions and net pay for each posted run.", group: "Payroll", module: "payroll", period: "range" },
  { slug: "payslip-register", title: "Payslip Register", description: "Every posted payslip with its deductions and payment.", group: "Payroll", module: "payroll", period: "range" },
  { slug: "loan-balances", title: "Loan Balances", description: "Employee loans: lent, recovered and still owed.", group: "Payroll", module: "payroll", period: "asAt" },
  { slug: "sales-tax", title: "Sales Tax", description: "Output and input tax by rate, and the net payable.", group: "Tax", module: "tax", period: "range" },
  { slug: "withholding-tax", title: "Withholding Tax", description: "Tax withheld from suppliers and by customers.", group: "Tax", module: "tax", period: "range" },
  { slug: "job-profitability", title: "Job Profitability", description: "Revenue, cost and margin per job.", group: "Jobs", module: "jobs", period: "range" },
];

export const reportBySlug = (slug: string) => REPORTS.find((r) => r.slug === slug);
