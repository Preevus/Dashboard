import { describe, expect, it, vi } from "vitest";
import type { Series } from "@/lib/series";

const mk = (ref: string, vals: Record<string, number>): Series => ({
  ref, title: ref, citation: "c", latest: Object.keys(vals).at(-1)!, retrieved: "x",
  freshness: { fresh: true, latest: null, ageDays: 1 },
  points: Object.entries(vals).map(([date, value]) => ({ date, value })),
});

vi.mock("@/lib/refs", () => ({ resolveRef: vi.fn() }));
import { resolveRef } from "@/lib/refs";
import { verifyRef } from "@/lib/crosscheck";
import { SourceError } from "@/lib/series";
import { checkLabel } from "@/lib/verify";

describe("verifyRef", () => {
  it("verifies RBA FX against FRED", async () => {
    vi.mocked(resolveRef).mockImplementation(async (r) =>
      r.startsWith("rba") ? mk("rba:F11.1/FXRUSD", { "2026-12-10": 0.652, "2026-12-11": 0.653 }) : mk("fred:DEXUSAL", { "2026-12-10": 0.6523, "2026-12-11": 0.6528 }));
    const out = await verifyRef("rba:F11.1/FXRUSD");
    expect(out.check.status).toBe("verified");
    expect(out.check.origin).toBe("independent");
    expect(checkLabel(out.check)).toBe("Verified by two sources");
    expect(out.secondary?.ref).toBe("fred:DEXUSAL");
  });
  it("marks BEA GDP against FRED GDPC1 as not an independent check", async () => {
    vi.mocked(resolveRef).mockImplementation(async (r) =>
      r.startsWith("bea") ? mk("bea:T10106/Q/A191RX", { "2026-04-01": 24000.5, "2026-07-01": 24200 }) : mk("fred:GDPC1", { "2026-04-01": 24000.5, "2026-07-01": 24200 }));
    const out = await verifyRef("bea:T10106/Q/A191RX");
    expect(out.check.status).toBe("verified");
    expect(out.check.origin).toBe("shared");
    expect(checkLabel(out.check)).toBe("Matches, but not an independent check");
  });
  it("disputes when the sources disagree", async () => {
    vi.mocked(resolveRef).mockImplementation(async (r) =>
      r.startsWith("rba") ? mk("rba:F11.1/FXRUSD", { "2026-12-10": 0.7 }) : mk("fred:DEXUSAL", { "2026-12-10": 0.6523 }));
    expect((await verifyRef("rba:F11.1/FXRUSD")).check.status).toBe("disputed");
  });
  it("reports a failed second source, never agreement", async () => {
    vi.mocked(resolveRef).mockImplementation(async (r) => {
      if (r.startsWith("fred")) throw new SourceError("stale_series", "stale", 422);
      return mk("rba:F11.1/FXRUSD", { "2026-12-10": 0.65 });
    });
    const out = await verifyRef("rba:F11.1/FXRUSD");
    expect(out.check.status).toBe("second_source_failed");
    expect(out.secondary).toBeNull();
  });
  it("labels unpaired series as single source", async () => {
    vi.mocked(resolveRef).mockResolvedValue(mk("abs:CPI/x", { "2026-10-01": 1 }));
    expect((await verifyRef("abs:CPI/x")).check.status).toBe("single_source");
  });
  it("compares RBA monthly cash rate with FRED monthly means", async () => {
    vi.mocked(resolveRef).mockImplementation(async (r) =>
      r.startsWith("rba") ? mk("rba:F1/FIRMMCRTD", { "2026-10-15": 4.35, "2026-10-31": 4.35, "2026-11-30": 4.35 }) : mk("fred:IRSTCI01AUM156N", { "2026-10-01": 4.4, "2026-11-01": 4.83 }));
    const out = await verifyRef("rba:F1/FIRMMCRTD");
    expect(out.check.overlap).toBe(2);
    expect(["verified", "minor_diff", "disputed"]).toContain(out.check.status);
  });
});
