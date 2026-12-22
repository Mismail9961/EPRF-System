export interface Country {
  code: string;
  name: string;
  currency: string;
  /** Fiscal years commonly start in this month (1-12). */
  fiscalYearStartMonth: number;
}

/** Pakistan first — Ledgerly's default market. */
export const COUNTRIES: readonly Country[] = [
  { code: "PK", name: "Pakistan", currency: "PKR", fiscalYearStartMonth: 7 },
  { code: "AE", name: "United Arab Emirates", currency: "AED", fiscalYearStartMonth: 1 },
  { code: "AU", name: "Australia", currency: "AUD", fiscalYearStartMonth: 7 },
  { code: "BD", name: "Bangladesh", currency: "BDT", fiscalYearStartMonth: 7 },
  { code: "CA", name: "Canada", currency: "CAD", fiscalYearStartMonth: 1 },
  { code: "DE", name: "Germany", currency: "EUR", fiscalYearStartMonth: 1 },
  { code: "EG", name: "Egypt", currency: "EGP", fiscalYearStartMonth: 7 },
  { code: "GB", name: "United Kingdom", currency: "GBP", fiscalYearStartMonth: 4 },
  { code: "IN", name: "India", currency: "INR", fiscalYearStartMonth: 4 },
  { code: "KE", name: "Kenya", currency: "KES", fiscalYearStartMonth: 7 },
  { code: "LK", name: "Sri Lanka", currency: "LKR", fiscalYearStartMonth: 1 },
  { code: "MY", name: "Malaysia", currency: "MYR", fiscalYearStartMonth: 1 },
  { code: "NG", name: "Nigeria", currency: "NGN", fiscalYearStartMonth: 1 },
  { code: "NZ", name: "New Zealand", currency: "NZD", fiscalYearStartMonth: 4 },
  { code: "OM", name: "Oman", currency: "OMR", fiscalYearStartMonth: 1 },
  { code: "QA", name: "Qatar", currency: "QAR", fiscalYearStartMonth: 1 },
  { code: "SA", name: "Saudi Arabia", currency: "SAR", fiscalYearStartMonth: 1 },
  { code: "SG", name: "Singapore", currency: "SGD", fiscalYearStartMonth: 1 },
  { code: "US", name: "United States", currency: "USD", fiscalYearStartMonth: 1 },
  { code: "ZA", name: "South Africa", currency: "ZAR", fiscalYearStartMonth: 3 },
];

export const CURRENCIES: readonly { code: string; name: string }[] = [
  { code: "PKR", name: "Pakistani Rupee" },
  { code: "AED", name: "UAE Dirham" },
  { code: "AUD", name: "Australian Dollar" },
  { code: "BDT", name: "Bangladeshi Taka" },
  { code: "CAD", name: "Canadian Dollar" },
  { code: "CNY", name: "Chinese Yuan" },
  { code: "EGP", name: "Egyptian Pound" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "Pound Sterling" },
  { code: "INR", name: "Indian Rupee" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "KES", name: "Kenyan Shilling" },
  { code: "LKR", name: "Sri Lankan Rupee" },
  { code: "MYR", name: "Malaysian Ringgit" },
  { code: "NGN", name: "Nigerian Naira" },
  { code: "NZD", name: "New Zealand Dollar" },
  { code: "OMR", name: "Omani Rial" },
  { code: "QAR", name: "Qatari Riyal" },
  { code: "SAR", name: "Saudi Riyal" },
  { code: "SGD", name: "Singapore Dollar" },
  { code: "USD", name: "US Dollar" },
  { code: "ZAR", name: "South African Rand" },
];

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code);
export const CURRENCY_CODES = CURRENCIES.map((c) => c.code);

export function countryByCode(code: string): Country | undefined {
  return COUNTRIES.find((c) => c.code === code);
}
