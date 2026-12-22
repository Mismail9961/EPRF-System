import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { SOURCE_LABELS } from "@/lib/source-links";
import { JOURNAL_SORTS, journalWhere } from "@/server/services/journals";
import { scope } from "@/server/tenant";

import { EXPORT_LIMIT, type Exporter } from "./types";

/** One row per journal line, so the export can be re-imported or pivoted. */
export const journalsExporter: Exporter = {
  module: "accounts",
  title: "Journal entries",
  columns: [
    { key: "date", header: "Date" },
    { key: "entryNo", header: "Entry" },
    { key: "source", header: "Source" },
    { key: "memo", header: "Memo" },
    { key: "account", header: "Account" },
    { key: "party", header: "Customer / supplier" },
    { key: "description", header: "Description" },
    { key: "debit", header: "Debit", numeric: true },
    { key: "credit", header: "Credit", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: JOURNAL_SORTS, defaultSort: "date", extra: ["account"] });
    const lines = await db.journalLine.findMany({
      where: { ...scope(ctx), journalEntry: journalWhere(ctx, p) },
      orderBy: [{ date: "asc" }, { journalEntry: { entryNo: "asc" } }, { lineNo: "asc" }],
      take: EXPORT_LIMIT,
      include: {
        journalEntry: { select: { entryNo: true, source: true, memo: true } },
        ledgerAccount: { select: { code: true, name: true } },
        party: { select: { name: true } },
      },
    });
    return lines.map((l) => ({
      date: l.date.toISOString().slice(0, 10),
      entryNo: l.journalEntry.entryNo,
      source: SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source,
      memo: l.journalEntry.memo,
      account: `${l.ledgerAccount.code} ${l.ledgerAccount.name}`,
      party: l.party?.name ?? null,
      description: l.description,
      debit: l.debit.toFixed(4),
      credit: l.credit.toFixed(4),
    }));
  },
};
