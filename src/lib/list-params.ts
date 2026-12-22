/**
 * List pages are driven entirely by the URL: search, filters, sort and page
 * live in searchParams, so a filtered view can be bookmarked, shared and
 * exported with exactly the same query the table shows.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

export const PAGE_SIZES = [25, 50, 100] as const;

export interface ListParams<S extends string = string> {
  q: string;
  page: number;
  pageSize: number;
  sort: S;
  dir: "asc" | "desc";
  status: string;
  from: string;
  to: string;
  party: string;
  /** Any other single-valued filter, e.g. `type`, `warehouse`, `account`. */
  extra: Record<string, string>;
}

export interface ListResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

const first = (v: string | string[] | undefined): string =>
  (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseListParams<S extends string>(
  sp: SearchParams,
  options: { sorts: readonly S[]; defaultSort: S; defaultDir?: "asc" | "desc"; extra?: readonly string[] },
): ListParams<S> {
  const sortRaw = first(sp.sort) as S;
  const dirRaw = first(sp.dir);
  const pageRaw = Number.parseInt(first(sp.page) || "1", 10);
  const sizeRaw = Number.parseInt(first(sp.pageSize) || "25", 10);
  const from = first(sp.from);
  const to = first(sp.to);

  const extra: Record<string, string> = {};
  for (const key of options.extra ?? []) {
    const v = first(sp[key]);
    if (v) extra[key] = v;
  }

  return {
    q: first(sp.q).slice(0, 100),
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    pageSize: (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : 25,
    sort: options.sorts.includes(sortRaw) ? sortRaw : options.defaultSort,
    dir: dirRaw === "asc" || dirRaw === "desc" ? dirRaw : (options.defaultDir ?? "desc"),
    status: first(sp.status),
    from: ISO.test(from) ? from : "",
    to: ISO.test(to) ? to : "",
    party: first(sp.party),
    extra,
  };
}

/** Prisma skip/take for a page. */
export function paginate(params: { page: number; pageSize: number }) {
  return { skip: (params.page - 1) * params.pageSize, take: params.pageSize };
}

/** Inclusive date-range filter for a `@db.Date` column. */
export function dateRange(params: { from: string; to: string }) {
  if (!params.from && !params.to) return undefined;
  return {
    ...(params.from ? { gte: new Date(`${params.from}T00:00:00.000Z`) } : {}),
    ...(params.to ? { lte: new Date(`${params.to}T00:00:00.000Z`) } : {}),
  };
}

/** Turn searchParams back into a query string (for export links). */
export function toQueryString(sp: SearchParams, omit: readonly string[] = []): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (omit.includes(key)) continue;
    const v = first(value);
    if (v) qs.set(key, v);
  }
  return qs.toString();
}
