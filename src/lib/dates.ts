import { format, formatDistanceToNowStrict, parseISO } from "date-fns";

export const DATE_FORMATS = [
  { value: "dd/MM/yyyy", label: "31/12/2026 (DD/MM/YYYY)" },
  { value: "MM/dd/yyyy", label: "12/31/2026 (MM/DD/YYYY)" },
  { value: "yyyy-MM-dd", label: "2026-12-31 (YYYY-MM-DD)" },
  { value: "dd MMM yyyy", label: "31 Dec 2026" },
  { value: "MMM dd, yyyy", label: "Dec 31, 2026" },
] as const;

export function formatDate(
  value: Date | string | null | undefined,
  pattern = "dd/MM/yyyy",
): string {
  if (!value) return "—";
  const date = typeof value === "string" ? parseISO(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return format(date, pattern);
}

export function formatDateTime(
  value: Date | string | null | undefined,
  pattern = "dd/MM/yyyy",
): string {
  if (!value) return "—";
  const date = typeof value === "string" ? parseISO(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return `${format(date, pattern)} ${format(date, "HH:mm")}`;
}

export function formatRelative(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? parseISO(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatDistanceToNowStrict(date)} ago`;
}

/** UTC midnight, matching what the `@db.Date` columns store. */
export function dateOnly(value: Date = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

export function todayISO(): string {
  return dateOnly().toISOString().slice(0, 10);
}

/** Inclusive day difference, used by aging buckets. */
export function daysBetween(from: Date, to: Date): number {
  const ms = dateOnly(to).getTime() - dateOnly(from).getTime();
  return Math.round(ms / 86_400_000);
}
