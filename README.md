# FinResearch Dashboard

Next.js 16 dashboard using the Salt design system (`@salt-ds/core`, `@salt-ds/theme` next theme, Open Sans), with one route handler proxy (`src/app/api/data/[provider]/route.ts`) and TypeScript adapters.

- **FRED, RBA, FINRA** adapters (`src/lib/adapters`) are TypeScript ports of the connectors in `Preevus/treasury-fred-mcp` (`tfm/fred.py`, `rba.py`, `finra.py`, `freshness.py`). Same ref strings (`fred:DFF`, `rba:F1/FIRMMCRTD`, `finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL`) and the same 365 day freshness gate, judged in AEST (Australia/Brisbane). Stale series are refused.
- **BYOK**: keys are encrypted in the browser (`src/lib/vault.ts`, AES-GCM, PBKDF2 310000) and sent per request in `x-provider-key`. Never stored or logged server side. Keyed responses are `private, no-store`.
- **SSRF guard**: per-provider host allowlist plus `isSafePath` (`src/lib/providers.ts`). Upstream redirects are refused.
- Every integration is env gated. See `.env.example`.

```
npm install
npm run typecheck && npm test && npm run build
```

FINRA data needs your own credential (`CLIENT_ID:CLIENT_SECRET` as the provider key). FINRA terms limit use to non-commercial personal or professional purposes, with FINRA credited.
