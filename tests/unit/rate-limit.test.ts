import { describe, expect, it, vi } from "vitest";

describe("rate-limit window isolation", () => {
  it("does not prune an hourly quota when a minute quota triggers cleanup", async () => {
    vi.resetModules();
    const { allow } = await import("../../src/server/rate-limit");
    expect(allow("hour", 1, 3_600_000, 0)).toBe(true);
    for (let i = 0; i < 499; i++) allow("minute", 1000, 60_000, 120_000);
    expect(allow("hour", 1, 3_600_000, 120_000)).toBe(false);
    expect(allow("hour", 1, 3_600_000, 3_600_000)).toBe(true);
  });
});
