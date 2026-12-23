import { describe, expect, it } from "vitest";

import { growth, marginOf, runway, topWithRest } from "@/lib/analytics";
import { D } from "@/lib/money";

describe("analytics figures", () => {
  it("margin and growth have no value without a base", () => {
    expect(marginOf(D(200), D(150))?.toString()).toBe("25");
    expect(marginOf(D(0), D(10))).toBeNull();
    expect(growth(D(150), D(100))?.toString()).toBe("50");
    expect(growth(D(150), D(0))).toBeNull();
  });

  it("runway divides cash by the average fall, and has none when cash grew", () => {
    expect(runway(D(900), [D(-200), D(-100), D(0)]).months?.toString()).toBe("9");
    expect(runway(D(900), [D(-200), D(500)]).months).toBeNull();
    expect(runway(D(-50), [D(-200)]).months?.toString()).toBe("0");
    expect(runway(D(900), []).months).toBeNull();
  });

  it("keeps the largest rows and sums the rest", () => {
    const r = topWithRest([1, 5, 3, 2].map((n) => ({ amount: D(n) })), 2);
    expect(r.top.map((x) => x.amount.toString())).toEqual(["5", "3"]);
    expect(r.rest).toMatchObject({ count: 2 });
    expect(r.rest?.amount.toString()).toBe("3");
  });
});
