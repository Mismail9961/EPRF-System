import {
  ArrowLeftRight,
  BadgePercent,
  BarChart3,
  Boxes,
  Briefcase,
  Building2,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Home,
  Landmark,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
} from "lucide-react";

import type { Action, Module } from "@/lib/permissions";

export interface NavLeaf {
  title: string;
  href: string;
  /** Matches child routes too, e.g. /sales/invoice/new. */
  module: Module;
  action?: Action;
  description?: string;
  /** Shown in the Ctrl+K palette. */
  keywords?: string[];
}

export interface NavGroup {
  title: string;
  icon: LucideIcon;
  module: Module;
  /** A group may also be a link itself (Chart of Accounts). */
  href?: string;
  items: NavLeaf[];
}

export type NavEntry =
  | ({ kind: "link"; icon: LucideIcon } & NavLeaf)
  | ({ kind: "group" } & NavGroup);

/** The sidebar, exactly as specified. Settings is pinned in the footer. */
export const NAVIGATION: readonly NavEntry[] = [
  {
    kind: "link",
    title: "Home",
    href: "/home",
    icon: Home,
    module: "dashboard",
    keywords: ["start", "overview", "setup"],
  },
  {
    kind: "link",
    title: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
    module: "dashboard",
    keywords: ["kpi", "charts", "summary"],
  },
  {
    kind: "link",
    title: "Customers",
    href: "/customers",
    icon: Users,
    module: "customers",
    keywords: ["client", "debtor", "receivable"],
  },
  {
    kind: "link",
    title: "Suppliers",
    href: "/suppliers",
    icon: Building2,
    module: "suppliers",
    keywords: ["vendor", "creditor", "payable"],
  },
  {
    kind: "group",
    title: "Sales",
    icon: ShoppingCart,
    module: "sales",
    items: [
      { title: "Quotation", href: "/sales/quotation", module: "sales", keywords: ["quote", "estimate", "qt"] },
      { title: "Sale Order", href: "/sales/sale-order", module: "sales", keywords: ["so", "order"] },
      { title: "Delivery Note", href: "/sales/delivery-note", module: "sales", keywords: ["dn", "dispatch", "shipment"] },
      { title: "Return Delivery Note", href: "/sales/return-delivery-note", module: "sales", keywords: ["rdn", "customer return"] },
      { title: "Invoice", href: "/sales/invoice", module: "sales", keywords: ["inv", "bill customer", "tax invoice"] },
      { title: "Advance Invoice", href: "/sales/advance-invoice", module: "sales", keywords: ["prepayment", "deposit"] },
      { title: "Arrears Invoice", href: "/sales/arrears-invoice", module: "sales", keywords: ["back dated", "past due charge"] },
      { title: "Refund Invoice", href: "/sales/refund-invoice", module: "sales", keywords: ["credit note", "crn", "refund"] },
    ],
  },
  {
    kind: "group",
    title: "Purchase",
    icon: Truck,
    module: "purchase",
    items: [
      { title: "Purchase Requisition", href: "/purchase/purchase-requisition", module: "purchase", keywords: ["pr", "request", "approval"] },
      { title: "Purchase Order", href: "/purchase/purchase-order", module: "purchase", keywords: ["po"] },
      { title: "Goods Received Note", href: "/purchase/goods-received-note", module: "purchase", keywords: ["grn", "receive stock"] },
      { title: "Return Goods Received Note", href: "/purchase/return-goods-received-note", module: "purchase", keywords: ["rgrn", "return to supplier"] },
      { title: "Bill", href: "/purchase/bill", module: "purchase", keywords: ["supplier invoice", "payable"] },
      { title: "Advance Bill", href: "/purchase/advance-bill", module: "purchase", keywords: ["supplier advance", "prepayment"] },
      { title: "Arrears Bill", href: "/purchase/arrears-bill", module: "purchase", keywords: ["back dated bill"] },
      { title: "Refund Bill", href: "/purchase/refund-bill", module: "purchase", keywords: ["debit note", "dbn"] },
    ],
  },
  {
    kind: "group",
    title: "Bank",
    icon: Landmark,
    module: "bank",
    items: [
      { title: "Bank & Cash Accounts", href: "/bank/accounts", module: "bank", keywords: ["cash", "account", "balance"] },
      { title: "Receive Payment", href: "/bank/receive-payment", module: "bank", keywords: ["receipt", "collection", "customer payment"] },
      { title: "Make Payment", href: "/bank/make-payment", module: "bank", keywords: ["pay supplier", "disbursement"] },
      { title: "Transfers", href: "/bank/transfers", module: "bank", keywords: ["move money", "between accounts"] },
      { title: "Bank Reconciliation", href: "/bank/reconciliation", module: "bank", keywords: ["reconcile", "statement", "cleared"] },
      { title: "Cheque Register", href: "/bank/cheques", module: "bank", keywords: ["check", "cheque", "bounced", "cleared"] },
    ],
  },
  {
    kind: "link",
    title: "Expense",
    href: "/expenses",
    icon: Receipt,
    module: "expense",
    keywords: ["spend", "receipt", "petty cash"],
  },
  {
    kind: "group",
    title: "Inventory",
    icon: Boxes,
    module: "inventory",
    items: [
      { title: "Stock on Hand", href: "/inventory/stock-on-hand", module: "inventory", keywords: ["quantity", "availability"] },
      { title: "Warehouses", href: "/inventory/warehouses", module: "inventory", keywords: ["location", "store"] },
      { title: "Stock Adjustments", href: "/inventory/adjustments", module: "inventory", keywords: ["write off", "damage", "count"] },
      { title: "Stock Transfers", href: "/inventory/transfers", module: "inventory", keywords: ["move stock", "between warehouses"] },
      { title: "Stock Ledger", href: "/inventory/ledger", module: "inventory", keywords: ["movement", "history", "running balance"] },
    ],
  },
  {
    kind: "link",
    title: "Products / Items",
    href: "/items",
    icon: Package,
    module: "items",
    keywords: ["product", "sku", "service", "price"],
  },
  {
    kind: "group",
    title: "Chart of Accounts",
    icon: FileSpreadsheet,
    module: "accounts",
    href: "/accounts",
    items: [
      { title: "Accounts", href: "/accounts", module: "accounts", keywords: ["coa", "ledger account", "tree"] },
      { title: "Journal Entries", href: "/accounts/journals", module: "accounts", keywords: ["jv", "manual entry", "double entry"] },
      { title: "Opening Balances", href: "/accounts/opening-balances", module: "accounts", action: "approve", keywords: ["conversion", "brought forward", "migration"] },
    ],
  },
  {
    kind: "link",
    title: "Tax Center",
    href: "/tax-center",
    icon: BadgePercent,
    module: "tax",
    keywords: ["gst", "vat", "sales tax", "withholding", "filing"],
  },
  {
    kind: "group",
    title: "Employees",
    icon: ClipboardList,
    module: "employees",
    items: [
      { title: "Employee List", href: "/employees", module: "employees", keywords: ["staff", "people"] },
      { title: "Additions & Deductions", href: "/employees/components", module: "payroll", keywords: ["allowance", "bonus", "loan", "deduction"] },
      { title: "Payroll Settings", href: "/employees/payroll-settings", module: "payroll", keywords: ["tax slab", "overtime", "pay frequency"] },
      { title: "Payroll Periods", href: "/employees/periods", module: "payroll", keywords: ["month", "open", "close"] },
      { title: "Payroll Generation", href: "/employees/generation", module: "payroll", action: "create", keywords: ["run payroll", "generate"] },
      { title: "Salary Payments", href: "/employees/salary-payments", module: "payroll", keywords: ["pay salary", "payslip", "disburse"] },
      { title: "Attendance", href: "/employees/attendance", module: "payroll", keywords: ["present", "absent", "overtime"] },
      { title: "Leave", href: "/employees/leave", module: "payroll", keywords: ["holiday", "annual leave", "sick leave", "balance", "request"] },
    ],
  },
  {
    kind: "link",
    title: "Job Center",
    href: "/jobs",
    icon: Briefcase,
    module: "jobs",
    keywords: ["project", "profitability", "budget"],
  },
  {
    kind: "link",
    title: "Reports",
    href: "/reports",
    icon: FileText,
    module: "reports",
    keywords: ["profit and loss", "balance sheet", "trial balance", "aging"],
  },
  {
    kind: "link",
    title: "Analytical Reports",
    href: "/analytics",
    icon: BarChart3,
    module: "reports",
    keywords: ["trend", "margin", "yoy", "mom", "runway"],
  },
];

/** Pinned to the bottom of the sidebar. */
export const SETTINGS_ENTRY: { kind: "link"; icon: LucideIcon } & NavLeaf = {
  kind: "link",
  title: "Settings",
  href: "/settings",
  icon: Settings,
  module: "settings",
  keywords: ["company profile", "users", "currency", "numbering", "audit"],
};

/** The "+ New" quick-create menu in the top bar. */
export const QUICK_CREATE: ReadonlyArray<{
  title: string;
  href: string;
  icon: LucideIcon;
  module: Module;
  group: string;
}> = [
  { title: "Invoice", href: "/sales/invoice/new", icon: FileText, module: "sales", group: "Sell" },
  { title: "Quotation", href: "/sales/quotation/new", icon: FileText, module: "sales", group: "Sell" },
  { title: "Receive Payment", href: "/bank/receive-payment/new", icon: Wallet, module: "bank", group: "Sell" },
  { title: "Customer", href: "/customers/new", icon: Users, module: "customers", group: "Sell" },
  { title: "Bill", href: "/purchase/bill/new", icon: Receipt, module: "purchase", group: "Buy" },
  { title: "Purchase Order", href: "/purchase/purchase-order/new", icon: ShoppingCart, module: "purchase", group: "Buy" },
  { title: "Make Payment", href: "/bank/make-payment/new", icon: CreditCard, module: "bank", group: "Buy" },
  { title: "Expense", href: "/expenses/new", icon: Receipt, module: "expense", group: "Buy" },
  { title: "Supplier", href: "/suppliers/new", icon: Building2, module: "suppliers", group: "Buy" },
  { title: "Item", href: "/items/new", icon: Package, module: "items", group: "Records" },
  { title: "Journal Entry", href: "/accounts/journals/new", icon: FileSpreadsheet, module: "accounts", group: "Records" },
  { title: "Transfer", href: "/bank/transfers/new", icon: ArrowLeftRight, module: "bank", group: "Records" },
  { title: "Employee", href: "/employees/new", icon: ClipboardList, module: "employees", group: "Records" },
  { title: "Job", href: "/jobs/new", icon: Briefcase, module: "jobs", group: "Records" },
];

export type NavLeafWithGroup = NavLeaf & { group?: string };

/** Every navigable leaf, flattened — used by the command palette. */
function flattenNavigation(): NavLeafWithGroup[] {
  const leaves: NavLeafWithGroup[] = [];

  for (const entry of NAVIGATION) {
    if (entry.kind === "link") {
      leaves.push({
        title: entry.title,
        href: entry.href,
        module: entry.module,
        action: entry.action,
        description: entry.description,
        keywords: entry.keywords,
      });
      continue;
    }

    for (const item of entry.items) {
      leaves.push({ ...item, group: entry.title });
    }
  }

  leaves.push({
    title: SETTINGS_ENTRY.title,
    href: SETTINGS_ENTRY.href,
    module: SETTINGS_ENTRY.module,
    keywords: SETTINGS_ENTRY.keywords,
  });

  return leaves;
}

export const ALL_NAV_LEAVES: readonly NavLeafWithGroup[] = flattenNavigation();

/** True when `pathname` is this href or one of its children. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The most specific item matching the path: /accounts/journals/x → Journal Entries, not Accounts. */
export function activeItemHref(pathname: string, items: readonly { href: string }[]): string | null {
  let best: string | null = null;
  for (const item of items) {
    if (isActivePath(pathname, item.href) && (!best || item.href.length > best.length)) best = item.href;
  }
  return best;
}

export interface Crumb {
  title: string;
  href?: string;
}

/**
 * Breadcrumb trail for a pathname, derived from the navigation tree so the
 * sidebar and the breadcrumbs can never disagree.
 */
export function breadcrumbsFor(pathname: string): Crumb[] {
  if (pathname === "/home") return [{ title: "Home" }];

  for (const entry of NAVIGATION) {
    if (entry.kind === "link") {
      if (isActivePath(pathname, entry.href)) {
        return pathname === entry.href
          ? [{ title: entry.title }]
          : [{ title: entry.title, href: entry.href }];
      }
      continue;
    }

    const activeHref = activeItemHref(pathname, entry.items);
    for (const item of entry.items) {
      if (item.href === activeHref) {
        const crumbs: Crumb[] = [{ title: entry.title, href: entry.href }];
        crumbs.push(
          pathname === item.href
            ? { title: item.title }
            : { title: item.title, href: item.href },
        );
        return crumbs;
      }
    }
  }

  if (isActivePath(pathname, SETTINGS_ENTRY.href)) {
    return pathname === SETTINGS_ENTRY.href
      ? [{ title: SETTINGS_ENTRY.title }]
      : [{ title: SETTINGS_ENTRY.title, href: SETTINGS_ENTRY.href }];
  }

  return [];
}

/** "new" / an id at the end of the path becomes the last crumb. */
export function leafCrumb(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  const last = segments.at(-1);
  if (!last) return null;
  if (last === "new") return "New";
  if (last === "edit") return "Edit";
  return null;
}
