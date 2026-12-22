import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Label/value pairs on detail pages. */
export function DetailList({
  items,
  className,
  columns = 2,
}: {
  items: { label: string; value: ReactNode; className?: string }[];
  className?: string;
  columns?: 1 | 2 | 3 | 4;
}) {
  return (
    <dl
      className={cn(
        "grid gap-x-6 gap-y-4 text-sm",
        columns === 2 && "sm:grid-cols-2",
        columns === 3 && "sm:grid-cols-2 lg:grid-cols-3",
        columns === 4 && "sm:grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {items.map((i) => (
        <div key={i.label} className={cn("min-w-0", i.className)}>
          <dt className="text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 font-medium break-words">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A headline figure: label above, tabular value below. */
export function Stat({
  label,
  value,
  hint,
  tone,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "danger" | "success";
  className?: string;
}) {
  return (
    <div className={cn("bg-card rounded-xl border p-4", className)}>
      <p className="text-muted-foreground text-sm">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-xl font-semibold tracking-tight",
          tone === "danger" && "text-destructive",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-muted-foreground mt-1 text-xs">{hint}</p> : null}
    </div>
  );
}

/** Card with a title row, for detail-page sections. */
export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("bg-card rounded-xl border", className)}>
      {title || actions ? (
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          {title ? <h2 className="font-semibold">{title}</h2> : <span />}
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}
