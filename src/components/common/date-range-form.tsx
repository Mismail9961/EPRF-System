/** A plain GET form for a from/to window; works without JavaScript. */
export function DateRangeForm({
  action,
  from,
  to,
  hidden = {},
}: {
  action: string;
  from: string;
  to: string;
  hidden?: Record<string, string>;
}) {
  const input =
    "border-input bg-background focus-visible:ring-ring/50 h-9 rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none";
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">From</span>
        <input type="date" name="from" defaultValue={from} className={input} />
      </label>
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">To</span>
        <input type="date" name="to" defaultValue={to} className={input} />
      </label>
      <button
        type="submit"
        className="bg-secondary text-secondary-foreground hover:bg-secondary/80 focus-visible:ring-ring/50 h-9 rounded-md px-3 text-sm font-medium focus-visible:ring-[3px] focus-visible:outline-none"
      >
        Apply
      </button>
    </form>
  );
}
