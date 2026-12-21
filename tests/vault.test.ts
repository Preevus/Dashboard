import { describe, expect, it } from "vitest";
import { PBKDF2_ITERATIONS, decryptKeys, encryptKeys } from "@/lib/vault";

describe("vault", () => {
  it("round trips and uses 310000 iterations", async () => {
    const blob = await encryptKeys({ fred: "abc" }, "correct horse");
    expect(blob.iterations).toBe(310_000);
    expect(PBKDF2_ITERATIONS).toBe(310_000);
    expect(await decryptKeys(blob, "correct horse")).toEqual({ fred: "abc" });
  });
  it("rejects a wrong passphrase", async () => {
    const blob = await encryptKeys({ fred: "abc" }, "right");
    await expect(decryptKeys(blob, "wrong")).rejects.toThrow(/Wrong passphrase/);
  });
  it("never stores plaintext keys in the blob", async () => {
    const blob = await encryptKeys({ finnhub: "SECRETKEY123" }, "pw");
    expect(JSON.stringify(blob)).not.toContain("SECRETKEY123");
  });
  it("uses a fresh salt and iv each time", async () => {
    const a = await encryptKeys({}, "pw"); const b = await encryptKeys({}, "pw");
    expect(a.salt).not.toBe(b.salt); expect(a.iv).not.toBe(b.iv);
  });
});
