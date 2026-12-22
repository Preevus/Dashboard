import { describe, expect, it } from "vitest";
import { GROUPS, reading, row, SIGNALS } from "../src/lib/economy";

const sig = (id: string) => SIGNALS.find((s) => s.id === id)!;
const measure = (id: string) => GROUPS.flatMap((g) => g.items).find((m) => m.id === id)!;

describe("economy", () => {
  it("lists each series once in a group", () => {
    for (const g of [...GROUPS.map((x) => x.items), SIGNALS]) expect(new Set(g.map((m) => m.id)).size).toBe(g.length);
  });
  it("covers every free BullrunData indicator except yearly household income, which is too old", () => {
    const all = new Set([...GROUPS.flatMap((g) => g.items), ...SIGNALS].map((m) => m.id));
    for (const id of "AWHMAN CP CPIAUCSL CPILFESL CSUSHPISA CUSR0000SEHA CUSR0000SEHC DFF DFII10 DGORDER DGS10 DGS2 DGS30 DGS3MO DRCCLACBS DRCRELEXFACBS DRSFRMACBS EXHOSLUSM495S GDPC1 HOUST HOUST5F HSN1F IC4WSA INDPRO IPMAN JTSQUR MANEMP MCUMFN MORTGAGE15US MORTGAGE30US MSACSR PAYEMS PCEPI PCEPILFE PERMIT PERMIT5 PPIACO PSAVERT REVOLSL RHORUSQ156N RHVRUSQ156N RPI RRSFS RRVRUSQ156N T10Y2Y T10Y3M TCU TDSP TEMPHELPS UNRATE USSTHPI WALCL FDHBFIN".split(" ")) expect(all, id).toContain(id);
  });
  it("flags building permits on the real November 2026 figures", () => {
    const r = reading(sig("PERMIT"), [{ date: "2025-10-01", value: 1418 }, { date: "2025-11-01", value: 1414 }, { date: "2026-10-01", value: 1297 }, { date: "2026-11-01", value: 1191 }]);
    expect(r.value).toBeCloseTo(-15.77, 2);
    expect(r.warn).toBe(true);
  });
  it("warns exactly at the published Sahm line and on a falling quarter", () => {
    expect(reading(sig("SAHMREALTIME"), [{ date: "2026-11-01", value: 0.5 }]).warn).toBe(true);
    expect(reading(sig("SAHMREALTIME"), [{ date: "2026-11-01", value: 0.49 }]).warn).toBe(false);
    expect(reading(sig("T10Y3M"), [{ date: "2026-12-18", value: 0 }]).warn).toBe(false);
    const gdp = reading(sig("GDPC1"), [{ date: "2026-04-01", value: 24408.011 }, { date: "2026-07-01", value: 24665.201 }]);
    expect(gdp.value).toBeCloseTo(1.0537, 3);
    expect(gdp.warn).toBe(false);
  });
  it("shows levels, growth and changes in the right units", () => {
    const homes = row(measure("EXHOSLUSM495S"), [{ date: "2025-11-01", value: 4090000 }, { date: "2026-10-01", value: 3720000 }, { date: "2026-11-01", value: 3490000 }]);
    expect(homes.value).toBe(3490); expect(homes.previous).toBe(3720); expect(homes.change).toBeCloseTo(-14.67, 2);
    const mort = row(measure("MORTGAGE30US"), [{ date: "2025-12-18", value: 6.2 }, { date: "2026-12-17", value: 7.15 }]);
    expect(mort.change).toBeNull(); // nothing on or before the date a year earlier
    expect(row(measure("MORTGAGE30US"), [{ date: "2025-12-11", value: 6.2 }, { date: "2026-12-17", value: 7.15 }]).change).toBeCloseTo(0.95, 9);
    expect(row(measure("UNRATE"), [{ date: "2025-10-01", value: 4.4 }, { date: "2026-11-01", value: 4 }]).change).toBeNull();
    expect(() => row(measure("CPIAUCSL"), [{ date: "2026-11-01", value: 337 }])).toThrow("too little history");
  });
});
