import { describe, expect, it, vi } from "vitest";

import { UNREACHABLE, reach } from "@/lib/reach";

describe("reach", () => {
  it("passes a result through, good or bad", async () => {
    await expect(reach(Promise.resolve({ ok: true as const, data: 7 }))).resolves.toEqual({ ok: true, data: 7 });
    await expect(reach(Promise.resolve({ ok: false as const, error: "Locked." }))).resolves.toEqual({ ok: false, error: "Locked." });
  });
  it("turns a lost connection into a failed result", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(reach(Promise.reject(new TypeError("Failed to fetch")))).resolves.toMatchObject({ ok: false, error: UNREACHABLE });
  });
});
