import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const QUESTIONS = [
  {
    q: "What is set up when I create a company?",
    a: "A standard chart of accounts, sales tax and withholding rates, and numbering for every document type, such as INV-0001 and BILL-0001. You can rename accounts, add your own and change prefixes in Settings.",
  },
  {
    q: "Can I delete an invoice I posted by mistake?",
    a: "You void it instead. Voiding writes a reversing journal entry, so the ledger stays complete and the audit log shows who voided it and when. Drafts that were never posted can be discarded.",
  },
  {
    q: "Can I change the base currency later?",
    a: "Only until you post your first transaction. After that every balance is held in the base currency, so it is fixed. Foreign-currency documents are still supported at any time.",
  },
  {
    q: "Is my company's data visible to anyone else?",
    a: "No. Every record belongs to one company, and every query is limited to the company you are signed in to. Team members see only the modules their role allows.",
  },
  {
    q: "Can I bring in data from spreadsheets?",
    a: "Yes. Bank statements and attendance import from CSV, and every list and report exports to CSV or Excel. A full data export is available in Settings.",
  },
] as const;

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-16 border-b">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16 lg:py-28">
        <h2 className="font-display text-3xl leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:text-[2.625rem]">
          Questions accountants ask first.
        </h2>
        <Accordion type="single" collapsible className="border-t">
          {QUESTIONS.map(({ q, a }, i) => (
            <AccordionItem key={q} value={`q${i}`}>
              <AccordionTrigger className="py-5 text-base font-semibold hover:no-underline">
                {q}
              </AccordionTrigger>
              <AccordionContent className="text-muted-foreground max-w-[60ch] pb-5 text-[0.9375rem] leading-relaxed">
                {a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
