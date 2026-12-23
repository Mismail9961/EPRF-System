import {
  Banknote,
  BarChart3,
  Boxes,
  BriefcaseBusiness,
  FileText,
  Landmark,
  Receipt,
  ShoppingCart,
  Users,
} from "lucide-react";

const MODULES = [
  {
    icon: FileText,
    name: "Sales",
    body: "Quotations, sale orders, delivery notes, invoices, advance and arrears invoices, and credit notes.",
  },
  {
    icon: ShoppingCart,
    name: "Purchase",
    body: "Requisitions with approval, purchase orders, goods received notes, bills and debit notes.",
  },
  {
    icon: Landmark,
    name: "Bank and cash",
    body: "Receive and make payments across many documents, transfers, cheques and statement reconciliation.",
  },
  {
    icon: Boxes,
    name: "Inventory",
    body: "Stock on hand per warehouse, adjustments, transfers and a stock ledger at weighted-average cost.",
  },
  {
    icon: Users,
    name: "Payroll",
    body: "Salary structures, allowances, loans, attendance and tax slabs, posted to the ledger and paid from the bank.",
  },
  {
    icon: Receipt,
    name: "Expenses",
    body: "Direct and recurring expenses with receipts, paid from any bank or cash account.",
  },
  {
    icon: Banknote,
    name: "Tax",
    body: "Sales tax and withholding rates per line, input against output, and filing periods you can mark filed.",
  },
  {
    icon: BriefcaseBusiness,
    name: "Jobs",
    body: "Tag invoices, bills, expenses and salaries to a job and see what it earned against its budget.",
  },
  {
    icon: BarChart3,
    name: "Reports",
    body: "Financial statements, aging, stock valuation, payroll and tax reports, with charts for trends.",
  },
] as const;

export function Modules() {
  return (
    <section id="modules" className="scroll-mt-16 border-b">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-28">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-end">
          <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.625rem]">
            Everything the business runs on, in one place.
          </h2>
          <p className="text-muted-foreground max-w-xl text-base leading-relaxed lg:justify-self-end">
            Each module posts to the same chart of accounts. Nothing is exported
            between systems or re-keyed at month end.
          </p>
        </div>

        <ul className="bg-border mt-14 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(({ icon: Icon, name, body }) => (
            <li key={name} className="bg-background flex gap-4 p-6 sm:p-7">
              <Icon className="text-primary mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">{name}</h3>
                <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
