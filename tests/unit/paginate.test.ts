import { describe, expect, it } from "vitest";

import { paginateRows, wrappedLines } from "@/lib/pdf/paginate";

const spec = { widths: [50, 50], first: 40, rest: 60, glyph: 5, lineHeight: 10, rowPadding: 0 };
const row = (id: string, kind = "line") => ({ kind, cells: [id, ""] });

describe("report PDF pagination", () => {
  it("fills the first page, then the longer ones, and loses nothing", () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(String(i)));
    const pages = paginateRows(rows, spec);
    expect(pages.map((p) => p.length)).toEqual([4, 6, 2]);
    expect(pages.flat()).toEqual(rows);
  });

  it("counts wrapped lines, and breaks a word wider than the column", () => {
    expect(wrappedLines("aaaa bbbb", 50, 5)).toBe(1);
    expect(wrappedLines("aaaaaa bbbbbb", 50, 5)).toBe(2);
    expect(wrappedLines("a".repeat(25), 50, 5)).toBe(3);
    expect(paginateRows([row("a".repeat(25)), row("b"), row("c")], spec).map((p) => p.length)).toEqual([2, 1]);
  });

  it("moves a heading to the page its rows are on", () => {
    const pages = paginateRows([row("1"), row("2"), row("3"), row("head", "section"), row("4")], spec);
    expect(pages.map((p) => p.map((r) => r.cells[0]))).toEqual([["1", "2", "3"], ["head", "4"]]);
  });

  it("always gives one page, even with no rows", () => {
    expect(paginateRows([], spec)).toEqual([[]]);
  });
});
