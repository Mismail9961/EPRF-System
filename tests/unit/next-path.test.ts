import { describe, expect, it } from "vitest";

import { safeNext } from "@/lib/next-path";

describe("safeNext", () => {
  it("keeps a path on this site", () => {
    expect(safeNext("/reports/trial-balance?to=2026-12-31")).toBe("/reports/trial-balance?to=2026-12-31");
  });
  it.each([undefined, null, "", "https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"])("sends %s home", (next) => {
    expect(safeNext(next)).toBe("/home");
  });
});
