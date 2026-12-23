import Link from "next/link";

/** Largest first, one hue: the length is the message and the figure sits beside it. A null width is a combined remainder, which has no bar: it is not one thing to compare. */
export function RankedBars({ rows, empty }: { rows: { key: string; name: string; href?: string; text: string; share: string; width: number | null }[]; empty: string }) {
  if (!rows.length) return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{r.href ? <Link href={r.href} className="hover:underline">{r.name}</Link> : r.name}</span>
            <span className="tabular shrink-0 font-medium">{r.text}<span className="text-muted-foreground ml-2 inline-block w-12 text-right font-normal">{r.share}</span></span>
          </div>
          {r.width === null ? null : <div className="mt-1 h-2" aria-hidden="true"><div className="bg-chart-1 h-2 rounded-r" style={{ width: `${Math.max(r.width, 0.5)}%` }} /></div>}
        </li>
      ))}
    </ul>
  );
}
