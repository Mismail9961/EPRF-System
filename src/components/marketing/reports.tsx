import { FileText } from "lucide-react";

const REPORT_GROUPS = [
  { name: "Financial", items: "Profit and loss, balance sheet, trial balance, general ledger, cash flow, day book" },
  { name: "Sales and purchase", items: "By customer, supplier and item, receivable and payable aging, statements" },
  { name: "Inventory", items: "Stock summary, valuation, movement and low stock" },
  { name: "Payroll and tax", items: "Payroll summary, payslip register, loan balances, sales tax and withholding" },
] as const;

const PNL = [
  { label: "Sales", value: "4,860,000.00" },
  { label: "Cost of goods sold", value: "(2,915,400.00)" },
  { label: "Gross profit", value: "1,944,600.00", strong: true },
  { label: "Salaries", value: "(612,000.00)", open: true },
  { label: "Rent and utilities", value: "(184,500.00)" },
  { label: "Net profit", value: "1,148,100.00", strong: true },
] as const;

export function Reports() {
  return (
    <section id="reports" className="scroll-mt-16 border-b">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:items-center lg:gap-16 lg:py-28">
        <div>
          <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.625rem]">
            Reports read the ledger, so every figure has a source.
          </h2>
          <p className="text-muted-foreground mt-4 max-w-xl text-base leading-relaxed">
            Click any amount to see the journal lines behind it, then open the
            invoice, bill or payslip that wrote them. Filter by date, export to
            PDF, Excel or CSV, or print.
          </p>

          <dl className="mt-10 divide-y border-y">
            {REPORT_GROUPS.map((g) => (
              <div key={g.name} className="grid grid-cols-1 gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
                <dt className="text-sm font-semibold">{g.name}</dt>
                <dd className="text-muted-foreground text-sm leading-relaxed">{g.items}</dd>
              </div>
            ))}
          </dl>
        </div>

        <figure className="relative">
          <div className="bg-card overflow-hidden rounded-2xl border">
            <div className="border-b px-5 py-4">
              <p className="font-display font-semibold">Profit and loss</p>
              <p className="text-muted-foreground text-sm">July to December, PKR</p>
            </div>
            <table className="tabular w-full text-sm">
              <caption className="sr-only">Example profit and loss statement</caption>
              <tbody>
                {PNL.map((r) => (
                  <tr
                    key={r.label}
                    className={
                      "open" in r
                        ? "bg-primary/8 outline-primary/40 outline-2 -outline-offset-2"
                        : "strong" in r
                          ? "border-t font-semibold"
                          : ""
                    }
                  >
                    <th scope="row" className="px-5 py-3 text-left [font-weight:inherit]">{r.label}</th>
                    <td className="px-5 py-3 text-right">{r.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* The drill-down a click on "Salaries" opens */}
          <div className="bg-popover relative z-10 mx-4 -mt-3 rounded-xl border p-4 shadow-lg sm:mr-0 sm:ml-auto sm:w-[22rem] lg:-mr-6">
            <p className="text-sm font-semibold">Salaries, 612,000.00</p>
            <ul className="mt-3 space-y-2 text-sm">
              {[
                { doc: "Payroll run, November", amount: "306,000.00" },
                { doc: "Payroll run, December", amount: "306,000.00" },
              ].map((d) => (
                <li key={d.doc} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <FileText className="text-primary size-4" aria-hidden="true" />
                    {d.doc}
                  </span>
                  <span className="tabular text-muted-foreground">{d.amount}</span>
                </li>
              ))}
            </ul>
          </div>
          <figcaption className="sr-only">
            Selecting the salaries line lists the two payroll runs that make up the amount.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
