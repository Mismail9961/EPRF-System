import { formatDate, formatDateTime } from "@/lib/dates";
import { type Numericish, formatMoney, formatQuantity } from "@/lib/money";

/**
 * Formatters bound to a company's settings, so every page renders money and
 * dates the way that company asked for (Settings → Preferences).
 */
export interface OrgFormat {
  baseCurrency: string;
  dateFormat: string;
  decimalPlaces: number;
}

export function formatters(org: OrgFormat) {
  return {
    /** "Rs 1,234.56" */
    money: (v: Numericish | null | undefined, currency = org.baseCurrency) =>
      formatMoney(v, { currency, decimalPlaces: org.decimalPlaces }),
    /** "1,234.56" — no symbol, for table columns under a currency header. */
    amount: (v: Numericish | null | undefined) =>
      formatMoney(v, { withSymbol: false, decimalPlaces: org.decimalPlaces }),
    /** "(1,234.56)" for negatives, as statements print them. */
    signed: (v: Numericish | null | undefined) =>
      formatMoney(v, { withSymbol: false, decimalPlaces: org.decimalPlaces, parenthesiseNegative: true }),
    qty: (v: Numericish | null | undefined) => formatQuantity(v, 4),
    date: (v: Date | string | null | undefined) => formatDate(v, org.dateFormat),
    dateTime: (v: Date | string | null | undefined) => formatDateTime(v, org.dateFormat),
  };
}

export type Formatters = ReturnType<typeof formatters>;
