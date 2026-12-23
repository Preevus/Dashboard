/** Browser safe: returns the provider id for a series ref without importing the server adapters. */
const SOURCES = ["fred", "rba", "finra", "sec", "abs", "ecb", "ust", "boe", "imf", "worldbank", "bis", "eurostat", "boc", "oecd", "eia", "bls", "bea"] as const;
export function parseRef(ref: string): (typeof SOURCES)[number] {
  const source = ref.split(":")[0].toLowerCase();
  const hit = SOURCES.find((s) => s === source);
  if (!hit || !ref.includes(":")) throw new Error(`Unknown series ref '${ref}'. Start with ${SOURCES.join(", ")} followed by a colon.`);
  return hit;
}
