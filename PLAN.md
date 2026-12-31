# Ledgerly — Build Plan

Multi-tenant cloud accounting & ERP SaaS. This document is the design of record:
schema, routes, folder structure, phase order, and every decision taken where the
spec was silent. Decisions are logged in [§9 Decision Log](#9-decision-log).

---

## 1. Stack

| Concern | Choice |
|---|---|
| Framework | Next.js 15 (App Router, RSC, server actions) |
| Language | TypeScript, `strict: true`, `noUncheckedIndexedAccess` |
| Styling | Tailwind CSS v4 (CSS-first config) + shadcn/ui + lucide-react |
| Database | PostgreSQL (Neon) via Prisma ORM |
| Auth | Better Auth — email/password, verification, reset, organization plugin |
| Validation | Zod schemas shared by client (React Hook Form) and server |
| Tables | TanStack Table v8 (server-driven pagination/sort/filter) |
| Charts | Recharts |
| PDFs | @react-pdf/renderer |
| Email | Resend (dev: console transport) |
| Money | Prisma `Decimal` + decimal.js — never a JS float |
| Unit tests | Vitest (accounting engine, tax, payroll, costing) |
| E2E | Playwright (signup → invoice → payment → report) |
| Files | Vercel Blob (S3-compatible adapter behind one interface) |
| Deploy | Vercel + Neon |

---

## 2. Folder structure

```
prisma/
  schema/                     # split Prisma schema files
    schema.prisma             # datasource, generator
    auth.prisma               # User, Session, Account, Verification, Organization, Member, Invitation
    accounting.prisma         # LedgerAccount, JournalEntry, JournalLine, FiscalYear, PeriodLock
    parties.prisma            # Party, PaymentTerm
    items.prisma              # Item, ItemCategory, Unit
    inventory.prisma          # Warehouse, StockLevel, StockMovement, StockAdjustment, StockTransfer
    tax.prisma                # TaxRate, TaxGroup, TaxFilingPeriod
    documents.prisma          # Document, DocumentLine, DocumentLink
    bank.prisma               # BankAccount, Payment, PaymentAllocation, BankTransaction, Transfer,
                              #   Cheque, Reconciliation, StatementLine
    expense.prisma            # Expense, RecurringExpense
    payroll.prisma            # Employee, SalaryComponent, PayrollPeriod, PayrollRun, Payslip, Attendance, ...
    jobs.prisma               # Job
    system.prisma             # NumberSeries, ExchangeRate, AuditLog, Attachment, Notification
    fbr.prisma                # FbrApiLog, FbrReference (FBR Digital Invoicing, D43)
  migrations/
  seed.ts
src/
  app/
    (marketing)/page.tsx                  # landing
    (auth)/login | signup | verify-email | forgot-password | reset-password
    (app)/
      layout.tsx                          # shell: sidebar + topbar + org guard
      home | dashboard
      customers | suppliers
      sales/<doc-slug>                    # 8 sales document types
      purchase/<doc-slug>                 # 8 purchase document types
      bank/{accounts,receive-payment,make-payment,transfers,reconciliation,cheques}
      expenses
      inventory/{stock-on-hand,warehouses,adjustments,transfers,ledger}
      items
      accounts            (+ /journals)   # Chart of Accounts
      tax-center
      employees/{list,components,settings,periods,generation,payments,attendance}
      jobs
      reports/<report-slug>
      analytics
      settings/<section>
    api/auth/[...all]/route.ts
    api/{upload,pdf,export}/...
  components/
    ui/                       # shadcn primitives
    layout/                   # sidebar, topbar, command palette, org switcher, breadcrumbs
    data-table/               # generic server-driven table
    documents/                # line-item editor, totals panel, status badge, conversion dialog
    charts/
  lib/
    db.ts                     # Prisma singleton
    auth.ts | auth-client.ts
    money.ts                  # Decimal helpers, amount-in-words
    permissions.ts            # role × module × action matrix
    validations/              # Zod schemas per module
    pdf/                      # document templates
    export/                   # csv + xlsx writers
    utils.ts
  server/
    tenant.ts                 # ⬅ THE scoping helper (see §4)
    platform.ts               # guard for Ledgerly Admin (/admin), the one cross-company view (D45)
    actions/                  # server actions per module
    services/
      ledger.ts               # postJournal / reverseJournal — the only writer of JournalLine
      numbering.ts            # atomic document numbers
      documents.ts            # create/approve/void/convert
      inventory.ts            # weighted-average costing, movements
      tax.ts
      payroll.ts
      reports/                # one module per report, all read from the ledger
    audit.ts
tests/
  unit/                       # Vitest
  e2e/                        # Playwright
```

---

## 3. Database schema

### 3.1 Auth & tenancy
- **User** — id, name, email (unique), emailVerified, image, timestamps.
- **Session** — userId, token, expiresAt, ipAddress, userAgent, **activeOrganizationId**.
- **Account** — Better Auth credential/OAuth rows (hashed password lives here).
- **Verification** — email-verify & password-reset tokens.
- **Organization** — name, slug, logoUrl, **country, baseCurrency (PKR), ntn, strn, address,
  phone, email, website, fiscalYearStartMonth, dateFormat, numberFormat, decimalPlaces,
  pdfAccentColor, pdfFooter, defaultTerms, timezone, onboardingState (Json)**.
- **Member** — organizationId, userId, role, timestamps. `@@unique([organizationId, userId])`.
- **MemberPermission** — optional per-member override: module, action, allowed.
- **Invitation** — organizationId, email, role, status, expiresAt, inviterId.

Roles: `OWNER | ADMIN | ACCOUNTANT | SALES | PURCHASE | HR | VIEWER`.

### 3.2 Accounting core
- **LedgerAccount** — orgId, code, name, type (`ASSET|LIABILITY|EQUITY|INCOME|EXPENSE`),
  subType, parentId (self-relation → tree), isSystem, **systemKey** (unique per org;
  `AR, AP, INVENTORY, OUTPUT_TAX, INPUT_TAX, RETAINED_EARNINGS, OPENING_BALANCE_EQUITY,
  COGS, SALES, SALES_RETURNS, CUSTOMER_ADVANCES, SUPPLIER_ADVANCES, SALARIES_EXPENSE,
  SALARIES_PAYABLE, PAYROLL_TAX_PAYABLE, STOCK_ADJUSTMENT, ROUNDING, WHT_RECEIVABLE,
  WHT_PAYABLE`), currency, isActive, description.
  `@@unique([organizationId, code])`.
- **JournalEntry** — orgId, entryNo, date, memo, source (`MANUAL|INVOICE|BILL|PAYMENT|
  EXPENSE|DELIVERY|GRN|ADJUSTMENT|TRANSFER|PAYROLL|OPENING|REVERSAL`), sourceType,
  sourceId, isReversal, reversesId, postedById, timestamps.
- **JournalLine** — orgId, journalEntryId, ledgerAccountId, **debit Decimal(18,4)**,
  **credit Decimal(18,4)**, description, lineNo, partyId?, jobId?, taxRateId?, employeeId?.
  Indexes: `(orgId, ledgerAccountId)`, `(orgId, journalEntryId)`, `(orgId, partyId)`, `(orgId, jobId)`.
- **FiscalYear** — orgId, name, startDate, endDate, status (`OPEN|CLOSED`).
- **PeriodLock** — orgId, lockedThrough (date), lockedById, note.

### 3.3 Parties, items, tax
- **Party** — orgId, type (`CUSTOMER|SUPPLIER|BOTH`), code, name, displayName, email, phone,
  ntn, strn, billingAddress Json, shippingAddress Json, paymentTermId, creditLimit,
  currency, openingBalance, openingBalanceDate, isActive, notes.
- **PaymentTerm** — orgId, name, days, isDefault.
- **Item** — orgId, sku, barcode, name, description, type (`INVENTORY|NON_INVENTORY|SERVICE`),
  categoryId, unitId, purchasePrice, salePrice, salesTaxRateId, purchaseTaxRateId,
  incomeAccountId, expenseAccountId, inventoryAccountId, reorderLevel, imageUrl,
  **avgCost Decimal(18,6)**, isActive.
- **ItemCategory**, **Unit** (name, symbol, precision).
- **TaxRate** — orgId, name, rate Decimal(9,4), kind (`SALES|WITHHOLDING|OTHER`), isCompound,
  outputAccountId, inputAccountId, isActive, isDefault.
- **TaxGroup** + **TaxGroupRate** (many-to-many with ordering for compounding).
- **TaxFilingPeriod** — orgId, name, startDate, endDate, status (`OPEN|FILED|PAID`),
  filedAt, paidAt, reference, outputTotal, inputTotal, netPayable.

### 3.4 Trade documents — one table, sixteen types
`Document` + `DocumentLine` + `DocumentLink` carry every sales and purchase document.
*Rationale in §9/D1.*

- **Document** — orgId, **direction (`SALES|PURCHASE`)**, **type** (`QUOTATION, SALE_ORDER,
  DELIVERY_NOTE, RETURN_DELIVERY_NOTE, INVOICE, ADVANCE_INVOICE, ARREARS_INVOICE,
  REFUND_INVOICE, PURCHASE_REQUISITION, PURCHASE_ORDER, GRN, RETURN_GRN, BILL,
  ADVANCE_BILL, ARREARS_BILL, REFUND_BILL`), number, partyId, date, dueDate, validUntil,
  reference, warehouseId, currency, exchangeRate, **status** (`DRAFT|PENDING_APPROVAL|
  APPROVED|SENT|PARTIAL|COMPLETED|PAID|CANCELLED|VOID`), subtotal, discountTotal, taxTotal,
  **total**, amountPaid, amountCredited, notes, internalNotes, terms, jobId,
  periodFrom, periodTo (arrears link to original period), createdById, approvedById,
  approvedAt, voidedAt, voidReason, journalEntryId.
  `@@unique([organizationId, type, number])`; indexes on `(orgId, direction, type, status)`,
  `(orgId, partyId)`, `(orgId, date)`.
- **DocumentLine** — orgId, documentId, lineNo, itemId, description, quantity Decimal(18,4),
  unitId, rate Decimal(18,6), discountType (`PERCENT|AMOUNT`), discountValue, discountAmount,
  taxRateId, taxAmount, lineTotal, ledgerAccountId, warehouseId, jobId,
  **qtyDelivered, qtyInvoiced, qtyReturned** (partial-conversion tracking).
- **DocumentLink** — orgId, fromDocumentId, toDocumentId, fromLineId?, toLineId?, quantity.
  Drives Quotation→SO→DN→Invoice and Requisition→PO→GRN→Bill, including partials.
- **AdvanceAdjustment** — advanceDocumentId, appliedToDocumentId, amount.

### 3.5 Inventory
- **Warehouse** — orgId, code, name, address, isDefault, isActive.
- **StockLevel** — orgId, itemId, warehouseId, quantity. `@@unique([itemId, warehouseId])`.
- **StockMovement** — orgId, itemId, warehouseId, date, type (`PURCHASE|SALE|RETURN_IN|
  RETURN_OUT|ADJUSTMENT|TRANSFER_IN|TRANSFER_OUT|OPENING`), quantity (signed),
  unitCost, value, **runningQty, runningValue** (ledger view), sourceType, sourceId, lineId, note.
- **StockAdjustment** (+ **StockAdjustmentLine**) — reason, warehouse, journalEntryId.
- **StockTransfer** (+ **StockTransferLine**) — from/to warehouse, date, status.

### 3.6 Bank
- **BankAccount** — orgId, name, kind (`BANK|CASH`), ledgerAccountId, accountNumber, iban,
  bankName, branch, currency, openingBalance, isDefault, isActive.
- **Payment** — orgId, direction (`RECEIVE|PAY`), number, partyId, bankAccountId, date,
  method (`CASH|CHEQUE|BANK_TRANSFER|CARD|ONLINE|OTHER`), reference, currency, exchangeRate,
  amount, **unapplied**, withholdingTaxAmount, status, notes, journalEntryId.
- **PaymentAllocation** — paymentId, documentId, amount. One payment → many invoices/bills.
- **BankTransaction** — orgId, bankAccountId, date, type, amount (signed), description,
  reference, sourceType, sourceId, reconciliationId, clearedDate, journalEntryId.
- **Transfer** — from/to bankAccountId, date, amount, fee, reference, journalEntryId.
- **Cheque** — orgId, chequeNumber, direction (`ISSUED|RECEIVED`), bankAccountId, partyId,
  amount, issueDate, dueDate, status (`PENDING|DEPOSITED|CLEARED|BOUNCED|CANCELLED`),
  clearedDate, paymentId.
- **Reconciliation** — orgId, bankAccountId, statementDate, statementBalance, bookBalance,
  difference, status (`IN_PROGRESS|COMPLETED`), completedAt, completedById.
- **StatementLine** — imported CSV rows awaiting match.

### 3.7 Expense
- **Expense** — orgId, number, date, partyId?, bankAccountId, expenseAccountId, amount,
  taxRateId, taxAmount, total, reference, description, receiptUrl, jobId, employeeId,
  isBillable, journalEntryId, recurringExpenseId.
- **RecurringExpense** — template + frequency, nextRunDate, isActive.

### 3.8 Payroll
- **Employee** — orgId, code, firstName, lastName, email, phone, cnic, departmentId,
  designationId, joiningDate, leavingDate, status (`ACTIVE|INACTIVE|TERMINATED`),
  bankName, bankAccountNumber, basicSalary, payFrequency, address, dateOfBirth, gender, userId?.
- **Department**, **Designation**.
- **SalaryComponent** — orgId, name, kind (`ADDITION|DEDUCTION`), calcType (`FIXED|
  PERCENT_OF_BASIC|PERCENT_OF_GROSS|FORMULA`), defaultValue, isRecurring, isTaxable,
  affectsOvertime, ledgerAccountId, isSystem.
- **EmployeeSalaryComponent** — employeeId, componentId, calcType, value, effectiveFrom,
  effectiveTo, isRecurring.
- **EmployeeLoan** (+ **LoanInstallment**) — principal, installmentAmount, startDate,
  balance, status; recovered automatically each payroll run.
- **PayrollSettings** — orgId, payFrequency, workingDaysPerMonth, overtimeMultiplier,
  lateDeductionRule, salariesExpenseAccountId, salariesPayableAccountId,
  taxPayableAccountId, pfPayableAccountId, loanReceivableAccountId.
- **TaxSlab** — orgId, fiscalYearId, fromAmount, toAmount, rate, fixedAmount.
- **PayrollPeriod** — orgId, name, startDate, endDate, payDate,
  status (`OPEN|PROCESSING|APPROVED|POSTED|PAID|CLOSED`). `@@unique([orgId, startDate, endDate])`.
- **PayrollRun** — periodId, status, totalGross, totalDeductions, totalNet,
  journalEntryId, approvedById, postedAt.
- **Payslip** — runId, employeeId, basic, totalAdditions, totalDeductions, netPay,
  daysInPeriod, daysWorked, daysAbsent, unpaidLeaveDays, overtimeHours, status, paymentId.
- **PayslipLine** — payslipId, componentId, name, kind, amount.
- **Attendance** — orgId, employeeId, date, status (`PRESENT|ABSENT|LEAVE|HALF_DAY|LATE|
  HOLIDAY|WEEKEND`), hoursWorked, overtimeHours, leaveTypeId, note.
  `@@unique([employeeId, date])`.
- **LeaveType**, **LeaveBalance**, **LeaveRequest**.

### 3.9 Jobs & system
- **Job** — orgId, code, name, partyId, status (`PLANNED|IN_PROGRESS|ON_HOLD|COMPLETED|
  CANCELLED`), startDate, endDate, budget, description. Costs/revenue roll up from
  `jobId` on Document, DocumentLine, Expense, JournalLine and Payslip.
- **NumberSeries** — orgId, docType, prefix, nextNumber, padding, resetPolicy
  (`NEVER|YEARLY|MONTHLY`), lastResetAt. `@@unique([orgId, docType])`.
- **ExchangeRate** — orgId, fromCurrency, toCurrency, rate, date.
- **AuditLog** — orgId, userId, action (`CREATE|UPDATE|DELETE|VOID|APPROVE|POST|LOGIN`),
  entity, entityId, before Json, after Json, ipAddress, userAgent, createdAt.
- **Attachment** — orgId, entity, entityId, fileName, url, mimeType, size, uploadedById.
- **Notification** — orgId, userId, type, title, body, link, readAt.

---

## 4. Tenant scoping — the single chokepoint

Every business table carries `organizationId`. All reads and writes go through
`src/server/tenant.ts`:

```ts
// Resolves session → active org → member → permissions. Throws if absent.
export async function requireTenant(): Promise<TenantContext>

// Asserts module+action against the role matrix. Throws ForbiddenError.
export async function requirePermission(module: Module, action: Action): Promise<TenantContext>

// Returns { organizationId } — spread into every Prisma `where`.
export function scope(ctx: TenantContext): { organizationId: string }

// Wraps a Prisma transaction with the audit actor bound.
export async function tenantTx<T>(ctx, fn: (tx) => Promise<T>): Promise<T>
```

Enforcement: an ESLint rule plus a Vitest guard assert that no file outside
`src/server/` imports `lib/db` directly, so a query can never skip scoping.

---

## 5. Accounting engine

`src/server/services/ledger.ts` is the **only** module that writes `JournalLine`.

```ts
postJournal(tx, ctx, {
  date, source, sourceType, sourceId, memo,
  lines: Array<{ accountId, debit?, credit?, partyId?, jobId?, taxRateId?, description? }>
})
```

Invariants, enforced in code and covered by Vitest:
1. `Σ debit === Σ credit` to 4 dp, else throw `UnbalancedJournalError`.
2. A line has either a debit or a credit, never both, never neither.
3. `date` must fall outside any `PeriodLock` and inside an `OPEN` fiscal year.
4. Posting happens inside the caller's `$transaction` — document and journal commit together.
5. Posted documents are never hard-deleted. `voidDocument` writes a mirror-image
   reversing entry, reverses stock movements, and sets status `VOID`.

Posting rules per document type:

| Document | Debit | Credit |
|---|---|---|
| Invoice | AR | Sales, Output Tax |
| Delivery Note | COGS | Inventory |
| Return Delivery Note | Inventory | COGS |
| Advance Invoice | AR | Customer Advances, Output Tax |
| Refund Invoice | Sales, Output Tax | AR |
| Bill | Inventory/Expense, Input Tax | AP |
| GRN | Inventory | Goods Received Not Invoiced |
| Advance Bill | Supplier Advances, Input Tax | AP |
| Refund Bill | AP | Inventory/Expense, Input Tax |
| Receive Payment | Bank, WHT Receivable | AR |
| Make Payment | AP | Bank |
| Expense | Expense, Input Tax | Bank/Cash |
| Stock Adjustment | Inventory *or* Stock Adjustment | the other side |
| Transfer | Bank (to) | Bank (from) |
| Payroll post | Salaries Expense | Salaries Payable, tax/PF/loan liabilities |
| Salary payment | Salaries Payable | Bank |

**Balances, aging and every report are derived from `JournalLine`**, never from stored
document totals. Stored totals exist only for list display and are reconciled by a
Vitest invariant test.

Costing: weighted average. `avgCost = (existingQty·avgCost + inQty·inCost) / (existingQty + inQty)`,
recomputed per item on every inbound movement; outbound movements consume at current `avgCost`.

---

## 6. Permissions

Modules: `dashboard, customers, suppliers, sales, purchase, bank, expense, inventory,
items, accounts, tax, employees, payroll, jobs, reports, settings`.
Actions: `view, create, edit, delete, approve`.

A matrix in `src/lib/permissions.ts` maps role → module → actions; `MemberPermission`
rows override it. The same matrix drives server guards *and* sidebar/button visibility,
so UI and server can never disagree.

---

## 7. Shared document behaviour

- **Numbering** — `numbering.ts` claims numbers with an atomic
  `UPDATE number_series SET next_number = next_number + 1 ... RETURNING` inside the
  document transaction. No gaps from concurrent creates.
- **Line editor** — one `<DocumentLineTable>`: item combobox, description, qty, unit, rate,
  discount (% or amount), tax, line total; add/remove/reorder; live subtotal, discount,
  per-rate tax breakdown, grand total, amount in words.
- **Conversion** — `convertDocument(fromId, toType, lineQuantities)` writes the new document,
  `DocumentLink` rows, and bumps `qtyDelivered`/`qtyInvoiced`; the source moves to
  `PARTIAL` or `COMPLETED` from the links, never from a flag.
- **PDF / email / duplicate / attachments / notes / activity** are one shared
  `DocumentActions` component across all sixteen types.
- **List pages** — one `DataTable` with server-side search, status/date/party filters,
  sorting, pagination, bulk actions and CSV/XLSX export.

---

## 8. Phases

1. **Foundation** — scaffold, Prisma schema, migrations, Better Auth (signup/login/verify/
   reset/Google), organization + COA/tax/number-series seeding, roles & permissions,
   tenant helper, app shell (sidebar, topbar, command palette, org switcher, theme), Settings.
2. **Ledger & masters** — Chart of Accounts tree, journal entries, opening balances,
   fiscal year & period lock, Customers, Suppliers, Items, Units, Categories, Tax Center.
3. **Sales** — all 8 documents, conversions, PDFs, email, list pages.
4. **Purchase & Expense** — all 8 documents, requisition approval workflow, expenses, recurring.
5. **Bank** — accounts, receive/make payment with allocation, transfers, cheque register,
   reconciliation, CSV import.
6. **Inventory** — stock on hand, warehouses, adjustments, transfers, stock ledger,
   weighted-average costing, low-stock alerts.
7. **Payroll** — employees, components, settings, tax slabs, periods, generation, approval,
   GL posting, salary payments, payslip PDFs, attendance.
8. **Job Center** — removed, see D42.
9. **Reporting** — Home, Dashboard, 25 reports, Analytical Reports, exports.
10. **Hardening** — seed data, Vitest + Playwright suites, responsive & a11y pass,
    README, Vercel config.

Gate at every phase boundary: `npm run typecheck && npm run lint && npm run test && npm run build`,
then a commit.

---

## 9. Decision Log

Where the spec was silent, Ledgerly follows QuickBooks / Zoho Books / Xero convention.

- **D1 — One `Document` table, not sixteen.** The sixteen sales and purchase documents share
  a header, lines, totals, numbering, status machine, PDF and conversion graph. A single
  table with `direction` + `type` gives one numbering service, one line editor, one PDF
  renderer and one generic conversion engine; sixteen tables would mean sixteen copies of
  each. Type-specific columns are nullable and guarded by Zod schemas per type.
- **D2 — One `Party` table with `type`, surfaced as two nav items.** A real business is
  often both customer and supplier; `BOTH` avoids duplicate records while Customers and
  Suppliers stay separate screens.
- **D3 — COA model is named `LedgerAccount`.** `Account` is taken by Better Auth.
- **D4 — Weighted-average costing** (spec-mandated), applied per item across all warehouses.
- **D5 — GRN posts to "Goods Received Not Invoiced"**, cleared by the Bill. This is the
  standard three-way-match treatment and keeps GRN and Bill independently voidable.
- **D6 — Advances are liabilities/assets, not income/expense.** Advance Invoice credits
  Customer Advances; applying it to a later invoice debits Customer Advances and credits AR.
- **D7 — Arrears documents** carry `periodFrom`/`periodTo` plus a `DocumentLink` to the
  original document, so the back-dated charge is traceable to its period.
- **D8 — Refund Invoice / Refund Bill are credit/debit notes.** They reverse sale and tax,
  then either settle through a payment or sit as an applicable credit.
- **D9 — Withholding tax** is captured on the payment, not the invoice: Pakistani practice,
  and the amount is only known when the payer deducts it.
- **D10 — Void, never delete.** Anything posted is reversed by a mirror journal entry.
- **D11 — Money is `Decimal(18,4)`; quantities `Decimal(18,4)`; unit costs `Decimal(18,6)`;
  tax rates `Decimal(9,4)`.** All arithmetic in decimal.js.
- **D12 — Base currency PKR**, foreign-currency documents store `exchangeRate` and post to
  the ledger in base currency.
- **D13 — Neon wiring.** Project `fancy-sun-32822845`, branch `production`, linked by
  `neon init` (`.neon`, `neon.ts`; Postgres only). `neon deploy` / `neon env pull` write
  `DATABASE_URL` (pooled, app runtime) and `DATABASE_URL_UNPOOLED` (direct, Prisma Migrate)
  into `.env.local`; app-only secrets live in the same file and survive a re-pull. Driver
  stays node-postgres via `@prisma/adapter-pg`, with `attachDatabasePool` for Vercel Fluid.
- **D14 — Happy-eyeballs timeout raised to 2s** in `src/lib/db.ts`. Node allows 250ms per
  address; from a distant dev machine the TCP handshake to us-east-2 (~230–280ms) exceeds
  it and connects fail with `ETIMEDOUT` though the DB is reachable.
- **D15 — Base currency locks at the first posted journal line** (QuickBooks/Xero behave
  the same). Every stored balance is in base currency; changing it later would silently
  re-denominate the books.
- **D16 — Invitations are written by our own team service**, not Better Auth's org
  endpoints, so they share the role rules (`assignableRoles`), the audit log and the
  "at least one owner" guard with role changes and removals. `/accept-invitation/[id]`
  requires the signed-in email to match the invited one.
- **D17 — One period lock date ("lock books through")**, as in Xero/Zoho. Unlocking clears
  the lock; the history stays in the audit log. Closing a fiscal year is a separate,
  reversible status that posting also respects.
- **D18 — Full data export is one Excel workbook, a sheet per table**, scoped to the
  active company and capped at `EXPORT_LIMIT` rows per sheet. Credentials and sessions are
  never exported. List pages export CSV/XLSX through `/api/export/[entity]` with the same
  filters the table shows; every export is audited.
- **D19 — Lookups (units, payment terms, categories) are hard-deleted only when unused**;
  anything referenced is refused with a message naming why.
- **D20 — Customer/supplier opening balances are open items.** Like QuickBooks, a party's
  opening balance creates an approved invoice (customer) or bill (supplier) numbered
  `OB-<code>`, posting Dr AR / Cr Opening Balance Equity (or Dr OBE / Cr AP) with the party
  on the control-account line. Payments allocate to it and aging ages it like any other
  document. Changing it voids the old item with a reversing entry and posts a new one;
  once payments are applied it is locked. Account-level opening balances
  (`/accounts/opening-balances`) exclude AR, AP, Inventory and OBE for the same reason —
  those come from parties and items — and the difference goes to OBE.
- **D21 — Interactive transactions allow 30s** (`transactionOptions` in `src/lib/db.ts`).
  A posting is many small queries in one transaction; at ~250ms per round trip from a
  distant client the 5s Prisma default fails mid-post. In production the function runs
  next to the database and posts finish in well under a second.
- **D22 — Tax Center reads tax from tagged ledger lines.** Every posting tags its tax
  lines with the rate (`JournalLine.taxRateId`). Output tax for a window is the net credit
  on the rate's collected account, input tax the net debit on its paid account. The
  taxable amount shown beside each rate is worked back (tax ÷ rate) rather than summed
  from document totals, so the report never disagrees with the ledger. Returns move
  Open → Filed (totals frozen) → Paid; the payment itself is a bank payment to the tax
  account. A rate's percentage is locked once it has been charged on a posting. Tax
  groups are not offered: documents carry one rate per line, as in QuickBooks Online.
  The compound flag is stored for later tax groups and has no effect on a single-rate
  line; tax-on-tax is not supported yet.
- **D23 — Opening stock is entered on the new-item form** per warehouse, posting
  Dr Inventory / Cr Opening Balance Equity at the costed value. After that, stock changes
  only through documents and adjustments, so the item form never edits quantities.
  `services/inventory.ts#recordMovement` is the only writer of StockLevel and
  StockMovement; it locks the item row (`FOR UPDATE`) so concurrent postings cannot read
  the same average.
- **D24 — One document engine, configured per type.** `lib/documents/config.ts` says
  for each type whether it posts, moves stock, is a receivable or a credit, and which
  types it converts into. Conversions write `DocumentLink` rows per line; the source's
  `qtyDelivered` / `qtyInvoiced` / `qtyReturned` counters and its status are rebuilt from
  live links (`links.ts#recomputeSource`) rather than incremented, so a void or a deleted
  draft can never leave a counter wrong. Quantities are re-checked against fresh
  remaining quantities at approval.
- **D25 — Posted documents are not edited.** Drafts can be edited or deleted; once
  approved a document can only be voided (reversing journal plus reversed stock
  movements), as in Xero. A void is refused while payments, credits or documents made
  from it exist. Quotations and sale orders never post, so they are cancelled instead.
  Numbers are claimed when the draft is created, so a deleted draft leaves a gap, which
  QuickBooks also allows.
- **D26 — Who moves stock on a sale.** A delivery note issues stock (Dr COGS /
  Cr Inventory) and the invoice made from it moves none. An invoice made straight from a
  sale order issues only what the order has not already delivered; any other invoice
  issues its stock lines. A return delivery note brings stock back at the cost it left
  at. This mirrors Zoho's "invoice or package first" choice without a setting.
- **D27 — Advances and refunds.** An advance invoice carries no tax and posts Dr AR /
  Cr Customer Advances; applying it to an invoice posts Dr Customer Advances / Cr AR. A
  refund invoice (credit note) posts Dr Sales Returns, Dr Output Tax / Cr AR; applying it
  to an invoice needs no journal, because both already sit in AR for the same customer,
  so only the settled amounts move. Removing an application reverses its journal.
- **D28 — Statements and PDFs are rendered on the server** with @react-pdf from the
  ledger (statement) and the stored document (invoice), in the company's brand colour.
  Email attaches the same PDF; without a Resend key the message is printed to the server
  log.
- **D29 — Purchases mirror sales through Goods Received Not Invoiced.** A GRN posts
  Dr Inventory / Cr GRNI at the order price; the bill for those goods posts Dr GRNI.
  A bill made straight from an order, or with no source, receives whatever the order
  has not, posting Dr Inventory at the bill price (costing rounding goes to Rounding).
  A return GRN takes stock out at average cost, Dr GRNI / Cr Inventory, and the refund
  bill (debit note) posts Dr AP / Cr GRNI for stock lines, so the pair nets GRNI to
  zero; a return GRN can be raised from a GRN or on its own. An advance bill posts
  Dr Supplier Advances / Cr AP and, applied to a bill, Dr AP / Cr Supplier Advances.
  A requisition is approved by a member with purchase → approve: that permission is
  the approval workflow.
- **D30 — A line with no item names its account.** Purchase lines without an item must
  choose an expense or asset account; sales lines may choose an income account and
  otherwise fall back to Sales.
- **D31 — Expenses post in base currency** from a base-currency bank or cash account
  (Dr expense, Dr input tax / Cr bank). Foreign-currency spending is a bill that is then
  paid. Recurring expenses do not run on a timer: "Post due expenses" records every run
  that has fallen due, each dated on its due date, one transaction per schedule so a
  failure in one does not block the others. Month steps keep the start day, clamped to
  month end.
- **D32 — Payments.** One payment settles many invoices or bills. Receipts post
  Dr Bank (net), Dr WHT Receivable / Cr AR (gross); payments post Dr AP / Cr Bank,
  Cr WHT Payable. Each allocation clears its document at the document's rate and the
  bank moves at the payment's rate; the difference is realised exchange gain or loss.
  What is not allocated stays on the party's control account (a customer's in AR, a
  supplier's in AP) as unapplied, and can be applied later to documents on that same
  control account without a journal. Foreign payments are allocated when recorded.
  Credit notes are refunded with a payment the other way (a refund invoice by a
  payment out, a refund bill by a receipt). Documents being allocated are row-locked.
  A payment with allocations blocks voiding its documents; voiding the payment
  reverses its journal, releases its allocations and cancels its cheque.
- **D33 — Bank transactions are derived from the ledger.** A bank account's
  register is built from the journal lines on its ledger account, one row per journal
  entry, so manual journals and reversals appear without special cases. Rows are
  synced on read under an advisory lock. Transfers and bank entries move base
  currency only; foreign-currency moves are journals at the bank's rate.
- **D34 — Reconciliation.** Opening is the last completed statement balance. Ticks
  save immediately; completing requires a zero difference and stamps the cleared
  date. Only the latest completed reconciliation of an account can be reopened.
  Imported CSV statement lines are de-duplicated on date, amount and description,
  auto-matched only when exactly one unreconciled transaction has the same amount
  within five days, and a line with nothing in the books (charges, interest) is
  posted from the statement as a bank entry and matched in one step. A bounced or
  cancelled cheque voids its payment.
- **D35 — Inventory operations.** Adjustments post straight away: increases come in
  at the cost entered (default: the current average; refused at zero cost), decreases
  leave at the average, and one journal carries the net change in value per inventory
  account against Stock Adjustment. A stock count enters the counted quantity and the
  form derives the change from what the warehouse holds. A revaluation changes an
  item's average without moving quantity, writing a zero-quantity movement with the
  change in value; it is corrected by revaluing again, not voided. Warehouse transfers
  leave at the average and arrive carrying exactly that value, so the average and the
  ledger do not move and no journal is written. Voids replay movements at their exact
  original value (reversals only), so stock valuation and the reversed journal agree
  and the remaining stock re-averages as if the voided movement never happened. Stock
  on hand shows total valuation beside the Inventory ledger balance so any drift is
  visible. When an issue takes an item's company-wide quantity to its reorder level or
  below, everyone with inventory access gets a notification.
- **D36 — Payroll.** Payslip lines store their role, ledger account and loan, so posting
  and reports never guess from a name. A run goes draft → approved → posted → paid and
  is undone by voiding, which reverses its journal. Each salary payment is one journal.
  Loan recovery happens when the run is posted. Attendance is locked once a run covering
  it is approved. System components (Overtime, Income Tax, Provident Fund, Loan Repayment,
  Absence Deduction) are matched by the names they are provisioned with. Approving leave
  writes LEAVE attendance, skipping weekly off days inferred from working days per month;
  leave taken is counted from attendance, so `LeaveBalance.used` is not written.
- **D37 — Jobs (removed, see D42).** A document's job is the default for its lines and a line can name
  another; a line cannot opt out when the document has one. The job is copied to every
  income and cost line it posts. Stock bought for a job costs the job when it is issued,
  not when it is bought. A completed job can still be tagged (late bills), a cancelled one
  cannot. Profitability is income less expense on ledger lines carrying the job.
- **D38 — Reports.** One catalogue (`src/lib/reports/catalog.ts`), one runner per report
  returning exact strings, and one page, one export route and one PDF that format them, so
  all four always agree. A report needs `reports:view` and the view permission of its own
  module. Every figure is from the ledger except: item reports read posted document lines,
  because ledger lines carry no item; stock reports read the stock ledger; payroll reports
  read posted payslips. Income and expense are never closed by a journal, so the balance
  sheet and trial balance show earlier years' profit as one "brought forward" row. Cash flow
  uses the direct method: the other side of every entry that touched cash. Aging is rebuilt
  for any date from payment and application dates. A detail report shows 1,000 lines on
  screen and in PDF, and says when it stops; its totals cover everything.
- **D39 — Withholding lines carry their tax rate,** as sales tax lines do. Without it the
  Tax Center could not see tax withheld on payments.
- **D40 — Settling locks the documents.** Payments and credit applications take
  `FOR UPDATE` on every document they touch, in id order, before reading what is open.
  Two at once used to be able to spend the same advance twice.
- **D41 — Demo data goes through the services.** `npm run seed` posts six months of trading
  in date order with the functions the app uses, only ever adds a company, and prints a
  random password unless one is given.
- **D42 — The Job Center is removed.** Its pages, pickers, report, search, export and
  permission are gone and nothing sets `jobId` any more. The `job` table and the `jobId`
  columns stay in the schema, unused, so no migration was needed and nothing was dropped.
- **D43 — FBR Digital Invoicing through PRAL as licensed integrator.** Each business
  picks "PRAL as licensed integrator" in IRIS, whitelists Ledgerly's outbound IPs and
  pastes its sandbox, then production, token into Settings → FBR Digital Invoicing; Ledgerly
  is not a licensed integrator itself. Tokens are AES-256-GCM ciphertext under
  `FBR_TOKEN_KEY` (outside the database), decrypted only in `src/server/fbr` at the moment
  of a call, never sent to the browser, logged, audited or exported; only Owner/Admin
  (settings → edit) can change them. Reported types: Invoice and Arrears Invoice as "Sale
  Invoice", Refund Invoice (credit note) as "Debit Note" carrying the original FBR number in
  `invoiceRefNo`; advance invoices are not a supply and are not reported. Approval runs
  local checks, then `validateinvoicedata`, outside any transaction: if FBR says invalid the
  document stays a draft with FBR's reasons on it; if FBR cannot be reached it is approved
  as issued offline. Then the journal posts exactly as before (FBR changes no posting rule)
  and `postinvoicedata` sends the exact JSON text stored on the document (`fbrRequest`,
  kept to recreate what was sent). Each post first claims the row (`fbrLockedUntil`), and a
  document with an FBR number is never sent again; FBR's number is unique per company.
  Only timeouts, 5xx and unreadable answers are retried (1 s, 5 s inline; 30 s, 2 min,
  10 min from the queue); an invalid answer is final until someone sends it again. Admins
  are notified of a refusal and of anything waiting over an hour. Amounts reach the JSON as
  bare numbers written from decimal strings, never through a JS number. A void of an
  accepted invoice is allowed within 72 hours of acceptance (it must also be cancelled in
  FBR's portal) and refused after, pointing to a credit note or an IRIS amend request.
  Reference lists are fetched per company with its own token into `FbrReference` (nightly
  by cron), so tenant scoping holds; before that the forms fall back to FBR's published
  province list and free text. The printed invoice carries FBR's number, a version-2 QR code
  at 1 × 1 inch encoding it, and the DI logo the business uploads (until then, the words
  "FBR Digital Invoicing System"; Ledgerly does not ship FBR's logo). Every PRAL call is in
  `FbrApiLog` with a SHA-256 of the body, never the body or token.
- **D44 — Production deploys migrate the database first.** `npm run build` runs
  `scripts/migrate-on-deploy.mjs` between `prisma generate` and `next build`: on a Vercel
  production build (`VERCEL_ENV=production`) it runs `prisma migrate deploy` over Neon's direct
  endpoint (`DATABASE_URL_UNPOOLED`, or `DATABASE_URL` without `-pooler`). A failed migration fails
  the build, so Vercel keeps the previous deployment live; code can never go live ahead of its
  schema, as happened twice with the FBR columns. Preview and local builds skip it, so a preview
  never changes a database another deployment uses. `src/lib/db.ts` does not require
  `DATABASE_URL` while Next.js builds (it never queries then); the running app still does.
- **D45 — Ledgerly Admin, the one cross-company view.** `/admin` is the operator's own area,
  with its own sign-in at `/admin/login` that lands straight on it, never on company onboarding,
  so an administrator needs no company. Overview: customer companies (new in 7 and 30 days,
  active in 30 days), users (verified, new, signed in within 30 days), sales invoices and
  documents created in 30 days, FBR stage counts, sign-ups per month for 12 months and the newest
  companies. Counts only: companies keep books in different currencies, so amounts are never
  added across them. Companies (`/admin/companies`, formerly `/platform`, which redirects): each
  company's FBR stage, what its profile still lacks, sandbox scenarios passed, invoices accepted,
  waiting and refused, connection failures in 24 hours, its team and recent PRAL log; plus whether
  the deployment-wide FBR variables are set. Users (`/admin/users`): every login, its sign-in
  methods, companies and roles, joined and last active. Administrators are the verified
  addresses in `PLATFORM_ADMIN_EMAILS`, outside the database, so no company can grant it; anyone
  else gets a 404. Two ways in: with `PLATFORM_ADMIN_PASSWORD` set (12+ characters), the
  administrator signs in with a listed address and that password and needs no account; the
  server sets an HttpOnly cookie holding a 12-hour token signed with a key derived from
  `BETTER_AUTH_SECRET` and the password, so changing the password signs every administrator out.
  A refusal pauses a second and never says which half was wrong. Without it, a verified Ledgerly
  account with a listed address; `npm run admin:create` makes or repairs one, with the password
  typed at a hidden prompt and stored only as Better Auth's hash. No password is ever in the
  repository. This is the only exception to tenant scoping: `src/server/platform.ts` is its
  guard and only `src/server/services/platform/**` reads across companies, taking the
  `PlatformAdmin` the guard returns. Apart from the deletions of D48 it is read-only (its other server actions sign the administrator
  in and out), so it cannot change a company's data or settings, and it never selects a token, its ciphertext, a password hash, a
  session token, or a stored request body beyond the scenario id read from it.
- **D46 — Whole-app inspection and hardening.** `tests/e2e/every-page.spec.ts` opens every
  linked page of a seeded company and fails on 404/5xx, the error screen, browser exceptions
  or console errors. Every response carries `X-Frame-Options: DENY` and
  `frame-ancestors 'none'` (no clickjacking), `nosniff`, a strict referrer policy and a
  permissions policy with camera, microphone and location off. The global search Zod-parses
  its term (at most 100 characters). Google sign-in sends a first-time user to onboarding and
  a failure back to the page it started from, with the reason as a toast read from a fixed
  list (never the raw query). Account linking keeps Better Auth's default: a Google identity
  joins an existing account only when that account's email is confirmed.

- **D47 — Strict FBR details on entry.** NTN, CNIC and STRN are checked by one rule set
  (`src/lib/validations/tax-ids.ts`) on the company profile, customers, suppliers and the buyer
  typed on an invoice: digits with optional spaces/dashes only; NTN 7 digits (the old
  `1234567-8` check-digit form is refused with a message, not trimmed); CNIC 13 digits not
  starting with 0; STRN 13 digits or the 7-digit NTN; obvious sample numbers refused. They are
  stored digits only. An STRN needs an NTN, a registered buyer needs an NTN, an unregistered
  buyer cannot have an STRN. Provinces are matched server-side to PRAL's synced list (else
  FBR's published one) and stored in FBR's spelling. While FBR reporting is on, or documents
  are still queued for FBR, the company NTN cannot change and the address cannot be cleared.
  Changing environment while reporting is on needs an explicit confirmation, and is refused
  while documents are queued. A token pasted with `Bearer`, quotes or stray characters is
  refused, as is the other environment's token pasted into this one.
- **D48 — Ledgerly Admin can delete a company, or a login with no company.** The one place
  posted records are hard-deleted, because the company that owns them goes too (an exception to
  non-negotiable 5). The company page has a Delete company dialog: it lists what goes (documents,
  journal entries, parties, items, members), warns about invoices reported to FBR in production
  (the business must keep its own records) and invoices still waiting to reach FBR, and enables
  its button only once the company's name is typed exactly. Members who belong to no other
  company, so would be left with no access, can be deleted with it (ticked by default); an
  administrator's login and the one doing the deleting never are. Users lists a Delete button
  only for a login with no company; the server refuses any other, an address on
  `PLATFORM_ADMIN_EMAILS` and the administrator's own login, and needs the email typed. Rows that
  hold `onDelete: Restrict` relations are removed first in `PURGE_ORDER`
  (`src/server/services/platform/delete.ts`; journal lines through `purgeCompanyLedger` in
  ledger.ts), then the company's cascade removes the rest, all in one transaction; a unit test
  fails if a new Restrict relation is not covered. Uploaded files under the company's id are then
  removed from Blob storage, best effort. Sessions pointing at the company are cleared, and a
  session whose active company no longer exists falls back to the user's next company, else
  onboarding. A deleted login's cached session cookie is caught by a database check before
  onboarding or creating a company, which signs it out. Each deletion is written to
  `PlatformAuditLog`, which has no link to any company or user so it outlives them, and is shown
  as the admin log on Users.
