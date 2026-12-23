// Server side of the two source check. The pairs are in check-pairs.ts.
import { crossCheck, type Checked } from "./compare-sources";
import { resolveRef } from "./refs";

export { PAIRS, findPair } from "./check-pairs";

export const verifyRef = (ref: string, keyFor: (source: string) => string | undefined = () => undefined): Promise<Checked> =>
  crossCheck(ref, (r) => resolveRef(r, keyFor(r.split(":")[0].trim().toLowerCase())));
