import type { Formatters } from "@/lib/format";

import type { ColumnKind } from "./types";

/** One cell as people read it. Exports use the raw value instead. */
export function formatCell(f: Formatters, kind: ColumnKind, value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  switch (kind) {
    case "money":
      return f.signed(value);
    case "qty":
      return f.qty(value);
    case "percent":
      return `${value}%`;
    case "date":
      return f.date(`${value}T00:00:00Z`);
    default:
      return value;
  }
}
