/**
 * Where a journal entry came from, as a link. Every posting stores
 * `sourceType` + `sourceId`; reports and ledgers use this to drill down from a
 * figure to the document that produced it.
 */

const SALES = ["QUOTATION", "SALE_ORDER", "DELIVERY_NOTE", "RETURN_DELIVERY_NOTE", "INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE", "REFUND_INVOICE"];
const PURCHASE = ["PURCHASE_REQUISITION", "PURCHASE_ORDER", "GOODS_RECEIVED_NOTE", "RETURN_GOODS_RECEIVED_NOTE", "BILL", "ADVANCE_BILL", "ARREARS_BILL", "REFUND_BILL"];

/** INVOICE → "invoice", GOODS_RECEIVED_NOTE → "goods-received-note". */
export const docSlug = (type: string) => type.toLowerCase().replace(/_/g, "-");
export const docTypeFromSlug = (slug: string) => slug.toUpperCase().replace(/-/g, "_");

export function documentHref(type: string, id: string): string {
  if (SALES.includes(type)) return `/sales/${docSlug(type)}/${id}`;
  if (PURCHASE.includes(type)) return `/purchase/${docSlug(type)}/${id}`;
  return `/accounts/journals`;
}

export function sourceHref(
  entry: { id: string; sourceType: string | null; sourceId: string | null },
  party?: { type: string } | null,
): string {
  const { sourceType: t, sourceId: id } = entry;
  if (!t || !id) return `/accounts/journals/${entry.id}`;
  if (SALES.includes(t) || PURCHASE.includes(t)) return documentHref(t, id);
  switch (t) {
    case "PaymentReceive":
      return `/bank/receive-payment/${id}`;
    case "PaymentPay":
      return `/bank/make-payment/${id}`;
    case "Expense":
      return `/expenses/${id}`;
    case "Transfer":
      return `/bank/transfers/${id}`;
    case "StockAdjustment":
      return `/inventory/adjustments/${id}`;
    case "StockTransfer":
      return `/inventory/transfers/${id}`;
    case "PayrollRun":
      return `/employees/generation/${id}`;
    case "SalaryPayment":
      return `/employees/salary-payments/${id}`;
    case "Party":
      return party?.type === "SUPPLIER" ? `/suppliers/${id}` : `/customers/${id}`;
    case "Item":
      return `/items/${id}`;
    case "EmployeeLoan":
      return `/employees/loans/${id}`;
    case "BankAccount":
      return `/bank/accounts/${id}`;
    default:
      return `/accounts/journals/${entry.id}`;
  }
}

export const SOURCE_LABELS: Record<string, string> = {
  MANUAL: "Manual journal",
  OPENING_BALANCE: "Opening balance",
  INVOICE: "Invoice",
  ADVANCE_INVOICE: "Advance invoice",
  ARREARS_INVOICE: "Arrears invoice",
  REFUND_INVOICE: "Refund invoice",
  DELIVERY_NOTE: "Delivery note",
  RETURN_DELIVERY_NOTE: "Return delivery note",
  BILL: "Bill",
  ADVANCE_BILL: "Advance bill",
  ARREARS_BILL: "Arrears bill",
  REFUND_BILL: "Refund bill",
  GOODS_RECEIVED_NOTE: "Goods received note",
  RETURN_GOODS_RECEIVED_NOTE: "Return GRN",
  PAYMENT: "Payment",
  EXPENSE: "Expense",
  STOCK_ADJUSTMENT: "Stock adjustment",
  STOCK_TRANSFER: "Stock transfer",
  BANK_TRANSFER: "Bank transfer",
  PAYROLL: "Payroll",
  PAYROLL_PAYMENT: "Salary payment",
  REVERSAL: "Reversal",
};
