import { afterEach, describe, expect, it, vi } from "vitest";
import { within } from "../src/lib/client-fetch";

describe("waiting for something optional", () => {
  afterEach(() => vi.useRealTimers());
  it("keeps a reply that arrives in time, gives up on a slow one and survives a failure", async () => {
    vi.useFakeTimers();
    const after = (ms: number) => new Promise<string>((r) => setTimeout(() => r("rate"), ms));
    const early = within(after(9_000), 10_000), late = within(after(50_000), 10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await early).toBe("rate");
    expect(await late).toBe("slow");
    expect(await within(Promise.reject(new Error("down")), 10_000)).toBeNull();
  });
});
