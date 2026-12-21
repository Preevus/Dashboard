# FinResearch Dashboard

Next.js 16 dashboard using the Salt design system (`@salt-ds/core`, `@salt-ds/theme` next theme, Open Sans), with one route handler proxy (`src/app/api/data/[provider]/route.ts`) and TypeScript adapters.

- **FRED, RBA, FINRA** adapters (`src/lib/adapters`) are TypeScript ports of the connectors in `Preevus/treasury-fred-mcp` (`tfm/fred.py`, `rba.py`, `finra.py`, `freshness.py`). Same ref strings (`fred:DFF`, `rba:F1/FIRMMCRTD`, `finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL`) and the same 365 day freshness gate, judged in AEST (Australia/Brisbane). Stale series are refused.
- **BYOK**: keys are encrypted in the browser (`src/lib/vault.ts`, AES-GCM, PBKDF2 310000) and sent per request in `x-provider-key`. Never stored or logged server side. Keyed responses are `private, no-store`.
- **SSRF guard**: per-provider host allowlist plus `isSafePath` (`src/lib/providers.ts`). Upstream redirects are refused.
- Every integration is env gated. See `.env.example`.

## Where each source comes from

| Source | Access | Key |
|---|---|---|
| FRED | `fred:DFF` via adapter (keyless CSV, or JSON API with key) | optional |
| ECB Data Portal | `ecb:EXR/D.USD.EUR.SP00.A` (SDMX-JSON) | none |
| RBA | `rba:F1/FIRMMCRTD` (table CSV) | none |
| ABS | `abs:CPI/1.10001.10.50.Q` (Data API, SDMX-CSV) | none |
| SEC EDGAR | `sec:AAPL/us-gaap/Assets?freq=Q` (XBRL companyconcept) | server `SEC_USER_AGENT` |
| FINRA | `finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL` | your `CLIENT_ID:CLIENT_SECRET` |
| Finnhub, Massive, Alpha Vantage | generic proxy `?path=` with your key | your key |
| CBOE | generic proxy `?path=` (path unverified) | none |
| yfinance | `services/optimiser` (Cloud Run), last failover tier | server `SERVICE_TOKEN` |
| FinImpulse | disabled until its developer docs confirm auth, limits and commercial terms | n/a |

Price failover: Massive, then Alpha Vantage, then yfinance. Quote failover: Finnhub, Alpha Vantage, yfinance. Each chart shows a source pill with the attempt trail, and `/audit` lists every attempt.

```
npm install
npm run typecheck && npm test && npm run build
```

FINRA data needs your own credential (`CLIENT_ID:CLIENT_SECRET` as the provider key). FINRA terms limit use to non-commercial personal or professional purposes, with FINRA credited.
