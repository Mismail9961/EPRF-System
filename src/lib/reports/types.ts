/**
 * Every report returns the same shape: exact decimal strings and ISO dates in
 * rows. The page, the PDF and the CSV/XLSX files each format it themselves,
 * so all four show the same figures.
 */
export type ColumnKind = "text" | "date" | "money" | "qty" | "percent" | "count";

export interface ReportColumn {
  key: string;
  header: string;
  kind: ColumnKind;
}

export interface ReportRow {
  id: string;
  cells: Record<string, string | null>;
  kind?: "line" | "section" | "subtotal" | "total";
  /** Drill-down: the first cell links here. */
  href?: string;
}

export interface ReportResult {
  columns: ReportColumn[];
  rows: ReportRow[];
  notes?: string[];
}

export const isNumeric = (kind: ColumnKind) => kind !== "text" && kind !== "date";
