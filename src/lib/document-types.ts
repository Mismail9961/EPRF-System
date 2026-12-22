/** Display names for every DocumentType, singular and plural. */
export const DOCUMENT_LABELS: Record<string, { one: string; many: string }> = {
  QUOTATION: { one: "Quotation", many: "Quotations" },
  SALE_ORDER: { one: "Sale order", many: "Sale orders" },
  DELIVERY_NOTE: { one: "Delivery note", many: "Delivery notes" },
  RETURN_DELIVERY_NOTE: { one: "Return delivery note", many: "Return delivery notes" },
  INVOICE: { one: "Invoice", many: "Invoices" },
  ADVANCE_INVOICE: { one: "Advance invoice", many: "Advance invoices" },
  ARREARS_INVOICE: { one: "Arrears invoice", many: "Arrears invoices" },
  REFUND_INVOICE: { one: "Refund invoice", many: "Refund invoices" },
  PURCHASE_REQUISITION: { one: "Purchase requisition", many: "Purchase requisitions" },
  PURCHASE_ORDER: { one: "Purchase order", many: "Purchase orders" },
  GOODS_RECEIVED_NOTE: { one: "Goods received note", many: "Goods received notes" },
  RETURN_GOODS_RECEIVED_NOTE: { one: "Return goods received note", many: "Return goods received notes" },
  BILL: { one: "Bill", many: "Bills" },
  ADVANCE_BILL: { one: "Advance bill", many: "Advance bills" },
  ARREARS_BILL: { one: "Arrears bill", many: "Arrears bills" },
  REFUND_BILL: { one: "Refund bill", many: "Refund bills" },
};

export const documentLabel = (type: string) => DOCUMENT_LABELS[type]?.one ?? type;
