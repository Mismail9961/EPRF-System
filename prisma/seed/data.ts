/** What the demo company trades in. Amounts are PKR. */
export const CUSTOMERS = [
  ["Al Noor Traders", "Karachi", "350000"],
  ["Hamza Electronics", "Lahore", ""],
  ["Indus Office Supplies", "Hyderabad", "500000"],
  ["Bright Star School System", "Karachi", ""],
  ["Meezan Textile Mills", "Faisalabad", "1500000"],
  ["Gulshan Medical Centre", "Karachi", ""],
  ["Crescent Software House", "Islamabad", "800000"],
  ["Rehman & Sons", "Multan", "250000"],
] as const;

export const SUPPLIERS = [
  ["Pak Digital Distributors", "Karachi"],
  ["Shaheen Paper Mills", "Lahore"],
  ["Orient Furniture Works", "Gujranwala"],
  ["Metro Networks", "Karachi"],
] as const;

export interface DemoItem {
  sku: string;
  name: string;
  type: "INVENTORY" | "SERVICE";
  sale: number;
  cost: number;
  reorder: number;
  opening: number;
  /** Index into SUPPLIERS. */
  supplier: number;
}
export const ITEMS: readonly DemoItem[] = [
  { sku: "LAP-14", name: "Laptop 14 inch, 16 GB", type: "INVENTORY", sale: 185_000, cost: 148_000, reorder: 6, opening: 12, supplier: 0 },
  { sku: "MON-24", name: "LED Monitor 24 inch", type: "INVENTORY", sale: 42_000, cost: 32_500, reorder: 10, opening: 20, supplier: 0 },
  { sku: "PRN-LJ", name: "Laser Printer", type: "INVENTORY", sale: 68_000, cost: 54_000, reorder: 5, opening: 8, supplier: 0 },
  { sku: "TON-85A", name: "Toner Cartridge 85A", type: "INVENTORY", sale: 6_500, cost: 4_100, reorder: 30, opening: 60, supplier: 0 },
  { sku: "PPR-A4", name: "A4 Paper, 5 reams", type: "INVENTORY", sale: 7_200, cost: 5_600, reorder: 40, opening: 80, supplier: 1 },
  { sku: "CHR-EXE", name: "Executive Chair", type: "INVENTORY", sale: 38_500, cost: 26_000, reorder: 8, opening: 14, supplier: 2 },
  { sku: "DSK-120", name: "Office Desk 120 cm", type: "INVENTORY", sale: 46_000, cost: 31_000, reorder: 6, opening: 10, supplier: 2 },
  { sku: "RTR-AX", name: "Wi-Fi Router AX3000", type: "INVENTORY", sale: 24_500, cost: 17_800, reorder: 10, opening: 18, supplier: 3 },
  { sku: "SVC-INST", name: "Installation and setup", type: "SERVICE", sale: 15_000, cost: 0, reorder: 0, opening: 0, supplier: 0 },
  { sku: "SVC-AMC", name: "Annual maintenance, monthly fee", type: "SERVICE", sale: 45_000, cost: 0, reorder: 0, opening: 0, supplier: 0 },
];

export const EMPLOYEES = [
  { code: "EMP-001", firstName: "Ayesha", lastName: "Khan", department: "Accounts", designation: "Accountant", basic: "120000" },
  { code: "EMP-002", firstName: "Bilal", lastName: "Ahmed", department: "Sales", designation: "Sales Executive", basic: "85000" },
  { code: "EMP-003", firstName: "Sana", lastName: "Malik", department: "Sales", designation: "Sales Executive", basic: "80000" },
  { code: "EMP-004", firstName: "Usman", lastName: "Tariq", department: "Operations", designation: "Store Keeper", basic: "55000" },
  { code: "EMP-005", firstName: "Zain", lastName: "Raza", department: "Operations", designation: "Technician", basic: "70000" },
] as const;

/** Paid every month: account code, amount, day, description. */
export const MONTHLY_EXPENSES = [
  ["6200", 110_000, 3, "Shop and warehouse rent"],
  ["6210", 38_000, 12, "Electricity and gas"],
  ["6220", 9_500, 14, "Internet and phones"],
  ["6410", 27_000, 20, "Delivery van fuel"],
  ["6520", 22_000, 22, "Online advertising"],
  ["5300", 16_500, 24, "Freight to customers"],
] as const;
