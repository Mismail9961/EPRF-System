/**
 * Role × module × action matrix.
 *
 * This one table drives both the server guards (`requirePermission`) and the
 * sidebar/button visibility, so the UI can never offer an action the server
 * will reject. Per-member overrides live in `MemberPermission`.
 */

export const ROLES = [
  "owner",
  "admin",
  "accountant",
  "sales",
  "purchase",
  "hr",
  "viewer",
] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = [
  "dashboard",
  "customers",
  "suppliers",
  "sales",
  "purchase",
  "bank",
  "expense",
  "inventory",
  "items",
  "accounts",
  "tax",
  "employees",
  "payroll",
  "jobs",
  "reports",
  "settings",
  "users",
  "audit",
] as const;
export type Module = (typeof MODULES)[number];

export const ACTIONS = ["view", "create", "edit", "delete", "approve"] as const;
export type Action = (typeof ACTIONS)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  accountant: "Accountant",
  sales: "Sales",
  purchase: "Purchase",
  hr: "HR / Payroll",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Full access, including billing, users and company deletion.",
  admin: "Full access to every module except transferring ownership.",
  accountant: "Books, banking, tax and reports. No user management.",
  sales: "Customers, sales documents and receipts.",
  purchase: "Suppliers, purchase documents, expenses and payments.",
  hr: "Employees, payroll and attendance.",
  viewer: "Read-only across the company.",
};

export const MODULE_LABELS: Record<Module, string> = {
  dashboard: "Dashboard",
  customers: "Customers",
  suppliers: "Suppliers",
  sales: "Sales",
  purchase: "Purchase",
  bank: "Bank & Cash",
  expense: "Expenses",
  inventory: "Inventory",
  items: "Products / Items",
  accounts: "Chart of Accounts & Journals",
  tax: "Tax Center",
  employees: "Employees",
  payroll: "Payroll",
  jobs: "Job Center",
  reports: "Reports",
  settings: "Settings",
  users: "Users & Roles",
  audit: "Audit Log",
};

const ALL: readonly Action[] = ACTIONS;
const VIEW: readonly Action[] = ["view"];
const CRUD: readonly Action[] = ["view", "create", "edit", "delete"];
const CRU: readonly Action[] = ["view", "create", "edit"];
const NONE: readonly Action[] = [];

type Matrix = Record<Role, Record<Module, readonly Action[]>>;

function everyModule(actions: readonly Action[]): Record<Module, readonly Action[]> {
  return Object.fromEntries(MODULES.map((m) => [m, actions])) as Record<
    Module,
    readonly Action[]
  >;
}

export const PERMISSION_MATRIX: Matrix = {
  owner: everyModule(ALL),

  admin: everyModule(ALL),

  accountant: {
    ...everyModule(NONE),
    dashboard: VIEW,
    customers: CRUD,
    suppliers: CRUD,
    sales: ALL,
    purchase: ALL,
    bank: ALL,
    expense: ALL,
    inventory: CRU,
    items: CRUD,
    accounts: ALL,
    tax: ALL,
    employees: VIEW,
    payroll: VIEW,
    jobs: CRU,
    reports: VIEW,
    settings: VIEW,
    audit: VIEW,
  },

  sales: {
    ...everyModule(NONE),
    dashboard: VIEW,
    customers: CRU,
    sales: CRU,
    bank: VIEW,
    inventory: VIEW,
    items: VIEW,
    jobs: VIEW,
    reports: VIEW,
  },

  purchase: {
    ...everyModule(NONE),
    dashboard: VIEW,
    suppliers: CRU,
    purchase: CRU,
    expense: CRU,
    bank: VIEW,
    inventory: CRU,
    items: CRU,
    jobs: VIEW,
    reports: VIEW,
  },

  hr: {
    ...everyModule(NONE),
    dashboard: VIEW,
    employees: ALL,
    payroll: ALL,
    jobs: VIEW,
    reports: VIEW,
  },

  viewer: everyModule(VIEW),
};

/** A member's effective permissions: the matrix plus their overrides. */
export type PermissionOverride = { module: string; action: string; allowed: boolean };

export function resolvePermissions(
  role: Role,
  overrides: readonly PermissionOverride[] = [],
): Set<string> {
  const granted = new Set<string>();
  const base = PERMISSION_MATRIX[role];
  for (const mod of MODULES) {
    for (const action of base[mod]) granted.add(`${mod}:${action}`);
  }
  for (const o of overrides) {
    const key = `${o.module}:${o.action}`;
    if (o.allowed) granted.add(key);
    else granted.delete(key);
  }
  return granted;
}

export function can(
  granted: ReadonlySet<string>,
  module: Module,
  action: Action,
): boolean {
  return granted.has(`${module}:${action}`);
}

/** Narrow an arbitrary stored string to a Role, defaulting to the safest one. */
export function parseRole(value: string | null | undefined): Role {
  const normalised = (value ?? "").toLowerCase();
  return (ROLES as readonly string[]).includes(normalised)
    ? (normalised as Role)
    : "viewer";
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Roles a given role is allowed to assign to someone else. */
export function assignableRoles(role: Role): readonly Role[] {
  if (role === "owner") return ROLES;
  if (role === "admin") return ROLES.filter((r) => r !== "owner");
  return [];
}
