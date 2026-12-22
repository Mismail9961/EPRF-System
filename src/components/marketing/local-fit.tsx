const LOCAL = [
  {
    title: "Sales tax and withholding",
    body: "Rates per line item, input tax against output tax each period, and withholding captured on the payment where it is deducted.",
  },
  {
    title: "NTN and STRN on every document",
    body: "Your registration numbers and your customer's print on invoices, bills and statements.",
  },
  {
    title: "Rupees first, other currencies too",
    body: "PKR as the base currency, with foreign-currency documents posted at the rate you record.",
  },
  {
    title: "Payroll the way it is paid here",
    body: "Income tax slabs, provident fund, loans recovered in installments, and attendance that adjusts pay.",
  },
] as const;

const TEAM = [
  {
    title: "Roles with per-module permissions",
    body: "Owner, admin, accountant, sales, purchase, payroll and view-only. Each can view, create, edit, delete or approve only what you allow.",
  },
  {
    title: "Several companies, one sign-in",
    body: "Switch companies from the top bar. Each company's data is kept separate from every other.",
  },
  {
    title: "Nothing posted is ever deleted",
    body: "Voiding writes a reversing entry, periods can be locked, and the audit log records who changed what and when.",
  },
] as const;

function List({ items }: { items: readonly { title: string; body: string }[] }) {
  return (
    <ul className="space-y-7">
      {items.map((i) => (
        <li key={i.title} className="border-primary/50 border-l-2 pl-5">
          <h3 className="font-semibold">{i.title}</h3>
          <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{i.body}</p>
        </li>
      ))}
    </ul>
  );
}

export function LocalFit() {
  return (
    <section className="border-b bg-[var(--paper)]">
      <div className="mx-auto grid max-w-6xl gap-16 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:gap-20 lg:py-28">
        <div>
          <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.25rem]">
            Built for how Pakistani businesses file.
          </h2>
          <div className="mt-10">
            <List items={LOCAL} />
          </div>
        </div>
        <div>
          <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.25rem]">
            Share the books without losing control.
          </h2>
          <div className="mt-10">
            <List items={TEAM} />
          </div>
        </div>
      </div>
    </section>
  );
}
