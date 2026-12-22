import "server-only";

import type {
  AccountSubType,
  AccountType,
  SystemAccount,
} from "@/generated/prisma/client";

/**
 * The standard Chart of Accounts seeded for every new organization.
 * `systemKey` accounts are the handles the posting engine looks up; they
 * cannot be deleted. Order matters: a parent must appear before its children.
 */
export interface CoaTemplateAccount {
  code: string;
  name: string;
  type: AccountType;
  subType: AccountSubType;
  parentCode?: string;
  systemKey?: SystemAccount;
  description?: string;
}

export const COA_TEMPLATE: readonly CoaTemplateAccount[] = [
  // ---------------------------------------------------------------- ASSETS
  { code: "1000", name: "Assets", type: "ASSET", subType: "CURRENT_ASSET" },
  { code: "1010", name: "Current Assets", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1000" },
  { code: "1100", name: "Cash in Hand", type: "ASSET", subType: "CASH", parentCode: "1010" },
  { code: "1110", name: "Bank Accounts", type: "ASSET", subType: "BANK", parentCode: "1010" },
  {
    code: "1200",
    name: "Accounts Receivable",
    type: "ASSET",
    subType: "ACCOUNTS_RECEIVABLE",
    parentCode: "1010",
    systemKey: "ACCOUNTS_RECEIVABLE",
    description: "Money owed by customers. Posted automatically by invoices and receipts.",
  },
  {
    code: "1210",
    name: "Undeposited Funds",
    type: "ASSET",
    subType: "CURRENT_ASSET",
    parentCode: "1010",
    systemKey: "UNDEPOSITED_FUNDS",
  },
  {
    code: "1300",
    name: "Inventory Asset",
    type: "ASSET",
    subType: "INVENTORY",
    parentCode: "1010",
    systemKey: "INVENTORY",
    description: "Stock on hand, valued at weighted-average cost.",
  },
  { code: "1400", name: "Prepaid Expenses", type: "ASSET", subType: "CURRENT_ASSET", parentCode: "1010" },
  {
    code: "1410",
    name: "Advances to Suppliers",
    type: "ASSET",
    subType: "CURRENT_ASSET",
    parentCode: "1010",
    systemKey: "SUPPLIER_ADVANCES",
    description: "Advance bills paid before goods or services are received.",
  },
  {
    code: "1420",
    name: "Input Tax Receivable",
    type: "ASSET",
    subType: "CURRENT_ASSET",
    parentCode: "1010",
    systemKey: "INPUT_TAX",
    description: "Sales tax paid on purchases, reclaimable against output tax.",
  },
  {
    code: "1430",
    name: "Withholding Tax Receivable",
    type: "ASSET",
    subType: "CURRENT_ASSET",
    parentCode: "1010",
    systemKey: "WHT_RECEIVABLE",
    description: "Tax withheld by customers on payments to us.",
  },
  {
    code: "1440",
    name: "Employee Loans & Advances",
    type: "ASSET",
    subType: "CURRENT_ASSET",
    parentCode: "1010",
    systemKey: "EMPLOYEE_LOAN_RECEIVABLE",
  },
  { code: "1500", name: "Fixed Assets", type: "ASSET", subType: "FIXED_ASSET", parentCode: "1000" },
  { code: "1510", name: "Furniture & Fixtures", type: "ASSET", subType: "FIXED_ASSET", parentCode: "1500" },
  { code: "1520", name: "Office Equipment", type: "ASSET", subType: "FIXED_ASSET", parentCode: "1500" },
  { code: "1530", name: "Vehicles", type: "ASSET", subType: "FIXED_ASSET", parentCode: "1500" },
  { code: "1590", name: "Accumulated Depreciation", type: "ASSET", subType: "FIXED_ASSET", parentCode: "1500" },

  // ----------------------------------------------------------- LIABILITIES
  { code: "2000", name: "Liabilities", type: "LIABILITY", subType: "CURRENT_LIABILITY" },
  { code: "2010", name: "Current Liabilities", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2000" },
  {
    code: "2100",
    name: "Accounts Payable",
    type: "LIABILITY",
    subType: "ACCOUNTS_PAYABLE",
    parentCode: "2010",
    systemKey: "ACCOUNTS_PAYABLE",
    description: "Money owed to suppliers. Posted automatically by bills and payments.",
  },
  {
    code: "2150",
    name: "Goods Received Not Invoiced",
    type: "LIABILITY",
    subType: "CURRENT_LIABILITY",
    parentCode: "2010",
    systemKey: "GOODS_RECEIVED_NOT_INVOICED",
    description: "Stock received on a GRN but not yet billed. Cleared by the supplier bill.",
  },
  {
    code: "2200",
    name: "Output Tax Payable",
    type: "LIABILITY",
    subType: "TAX_LIABILITY",
    parentCode: "2010",
    systemKey: "OUTPUT_TAX",
    description: "Sales tax charged to customers and owed to the revenue authority.",
  },
  {
    code: "2210",
    name: "Withholding Tax Payable",
    type: "LIABILITY",
    subType: "TAX_LIABILITY",
    parentCode: "2010",
    systemKey: "WHT_PAYABLE",
  },
  {
    code: "2300",
    name: "Customer Advances",
    type: "LIABILITY",
    subType: "CURRENT_LIABILITY",
    parentCode: "2010",
    systemKey: "CUSTOMER_ADVANCES",
    description: "Advance invoices billed before delivery. Applied against later invoices.",
  },
  {
    code: "2400",
    name: "Salaries Payable",
    type: "LIABILITY",
    subType: "CURRENT_LIABILITY",
    parentCode: "2010",
    systemKey: "SALARIES_PAYABLE",
  },
  {
    code: "2410",
    name: "Payroll Tax Payable",
    type: "LIABILITY",
    subType: "TAX_LIABILITY",
    parentCode: "2010",
    systemKey: "PAYROLL_TAX_PAYABLE",
  },
  {
    code: "2420",
    name: "Provident Fund Payable",
    type: "LIABILITY",
    subType: "CURRENT_LIABILITY",
    parentCode: "2010",
    systemKey: "PROVIDENT_FUND_PAYABLE",
  },
  { code: "2500", name: "Accrued Expenses", type: "LIABILITY", subType: "CURRENT_LIABILITY", parentCode: "2010" },
  { code: "2600", name: "Long Term Liabilities", type: "LIABILITY", subType: "LONG_TERM_LIABILITY", parentCode: "2000" },
  { code: "2610", name: "Long Term Loans", type: "LIABILITY", subType: "LONG_TERM_LIABILITY", parentCode: "2600" },

  // ---------------------------------------------------------------- EQUITY
  { code: "3000", name: "Equity", type: "EQUITY", subType: "EQUITY" },
  { code: "3100", name: "Owner's Capital", type: "EQUITY", subType: "EQUITY", parentCode: "3000" },
  { code: "3200", name: "Owner's Drawings", type: "EQUITY", subType: "EQUITY", parentCode: "3000" },
  {
    code: "3300",
    name: "Retained Earnings",
    type: "EQUITY",
    subType: "RETAINED_EARNINGS",
    parentCode: "3000",
    systemKey: "RETAINED_EARNINGS",
    description: "Accumulated profit carried forward from closed fiscal years.",
  },
  {
    code: "3400",
    name: "Opening Balance Equity",
    type: "EQUITY",
    subType: "EQUITY",
    parentCode: "3000",
    systemKey: "OPENING_BALANCE_EQUITY",
    description: "Balancing account for opening balances entered at setup.",
  },

  // ---------------------------------------------------------------- INCOME
  { code: "4000", name: "Income", type: "INCOME", subType: "SALES" },
  {
    code: "4100",
    name: "Sales Revenue",
    type: "INCOME",
    subType: "SALES",
    parentCode: "4000",
    systemKey: "SALES",
  },
  {
    code: "4200",
    name: "Sales Returns & Allowances",
    type: "INCOME",
    subType: "SALES",
    parentCode: "4000",
    systemKey: "SALES_RETURNS",
    description: "Contra-revenue for credit notes and customer returns.",
  },
  { code: "4300", name: "Discount Given", type: "INCOME", subType: "SALES", parentCode: "4000" },
  { code: "4400", name: "Other Income", type: "INCOME", subType: "OTHER_INCOME", parentCode: "4000" },
  {
    code: "4500",
    name: "Exchange Gain / Loss",
    type: "INCOME",
    subType: "OTHER_INCOME",
    parentCode: "4000",
    systemKey: "EXCHANGE_GAIN_LOSS",
  },

  // --------------------------------------------------------------- EXPENSE
  { code: "5000", name: "Cost of Sales", type: "EXPENSE", subType: "COST_OF_GOODS_SOLD" },
  {
    code: "5100",
    name: "Cost of Goods Sold",
    type: "EXPENSE",
    subType: "COST_OF_GOODS_SOLD",
    parentCode: "5000",
    systemKey: "COST_OF_GOODS_SOLD",
    description: "Stock consumed by deliveries, at weighted-average cost.",
  },
  {
    code: "5200",
    name: "Purchase Returns",
    type: "EXPENSE",
    subType: "COST_OF_GOODS_SOLD",
    parentCode: "5000",
    systemKey: "PURCHASE_RETURNS",
  },
  { code: "5300", name: "Freight & Carriage", type: "EXPENSE", subType: "COST_OF_GOODS_SOLD", parentCode: "5000" },
  {
    code: "5400",
    name: "Stock Adjustment Gain / Loss",
    type: "EXPENSE",
    subType: "COST_OF_GOODS_SOLD",
    parentCode: "5000",
    systemKey: "STOCK_ADJUSTMENT",
  },

  { code: "6000", name: "Operating Expenses", type: "EXPENSE", subType: "OPERATING_EXPENSE" },
  {
    code: "6100",
    name: "Salaries & Wages",
    type: "EXPENSE",
    subType: "PAYROLL_EXPENSE",
    parentCode: "6000",
    systemKey: "SALARIES_EXPENSE",
  },
  { code: "6110", name: "Employee Benefits", type: "EXPENSE", subType: "PAYROLL_EXPENSE", parentCode: "6000" },
  { code: "6120", name: "Staff Welfare", type: "EXPENSE", subType: "PAYROLL_EXPENSE", parentCode: "6000" },
  { code: "6200", name: "Rent", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6210", name: "Utilities", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6220", name: "Telephone & Internet", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6300", name: "Office Supplies", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6310", name: "Repairs & Maintenance", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6400", name: "Travel & Conveyance", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6410", name: "Vehicle Running Expenses", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6500", name: "Professional & Legal Fees", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6510", name: "Bank Charges", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6520", name: "Advertising & Marketing", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6600", name: "Insurance", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6610", name: "Depreciation", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6700", name: "Printing & Stationery", type: "EXPENSE", subType: "OPERATING_EXPENSE", parentCode: "6000" },
  { code: "6900", name: "Miscellaneous Expenses", type: "EXPENSE", subType: "OTHER_EXPENSE", parentCode: "6000" },
  {
    code: "6990",
    name: "Rounding Off",
    type: "EXPENSE",
    subType: "OTHER_EXPENSE",
    parentCode: "6000",
    systemKey: "ROUNDING",
  },
];

/** Accounts that exist only as headings — nothing posts directly to them. */
export const GROUP_ACCOUNT_CODES = new Set([
  "1000", "1010", "1500", "2000", "2010", "2600", "3000", "4000", "5000", "6000",
]);
