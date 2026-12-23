/**
 * Split table rows into pages before react-pdf sees them. Its own pagination
 * fails on a few hundred rows in one page ("unsupported number") and slows
 * down with the square of the count, so each page gets only the rows that fit.
 * Heights are estimated on the high side: a page may end early, never overflow.
 */
export interface PageSpec {
  /** Usable width of each column in points. */
  widths: number[];
  /** Room for rows on the first page (under the letterhead) and on later ones. */
  first: number;
  rest: number;
  /** Average glyph width and line height at the table's font size. */
  glyph: number;
  lineHeight: number;
  /** Padding and border added to every row. */
  rowPadding: number;
}

/** Lines a cell wraps to, breaking only at spaces unless a word is wider than the column. */
export function wrappedLines(text: string, width: number, glyph: number): number {
  const fit = Math.max(1, Math.floor(width / glyph));
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const need = used ? used + 1 + word.length : word.length;
    if (need <= fit) used = need;
    else {
      if (used) lines++;
      lines += Math.ceil(word.length / fit) - 1;
      used = word.length % fit || fit;
    }
  }
  return lines;
}

export function paginateRows<R extends { cells: string[]; kind: string }>(rows: readonly R[], spec: PageSpec): R[][] {
  const height = (r: R) => Math.max(1, ...r.cells.map((c, i) => (c ? wrappedLines(c, spec.widths[i] ?? 1, spec.glyph) : 1))) * spec.lineHeight + spec.rowPadding;
  const pages: R[][] = [[]];
  let left = spec.first;
  for (const row of rows) {
    const h = height(row);
    const page = pages[pages.length - 1]!;
    if (h > left && page.length) {
      // A heading must not be the last thing on a page.
      const carry = page.length > 1 && page[page.length - 1]!.kind === "section" ? [page.pop()!] : [];
      pages.push(carry);
      left = spec.rest - carry.reduce((a, r) => a + height(r), 0);
    }
    pages[pages.length - 1]!.push(row);
    left -= h;
  }
  return pages;
}
