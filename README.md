# FinResearch Dashboard

Next.js 16 dashboard using the Salt design system (`@salt-ds/core`, `@salt-ds/theme` next theme, Open Sans), with one route handler proxy (`src/app/api/data/[provider]/route.ts`) and TypeScript adapters.

- **FRED, RBA, FINRA** adapters (`src/lib/adapters`) are TypeScript ports of the connectors in `Preevus/treasury-fred-mcp` (`tfm/fred.py`, `rba.py`, `finra.py`, `freshness.py`). Same ref strings (`fred:DFF`, `rba:F1/FIRMMCRTD`, `finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL`) and the same 365 day freshness gate, judged in AEST (Australia/Brisbane). Stale series are refused.
- **BYOK**: keys are encrypted in the browser (`src/lib/vault.ts`, AES-GCM, PBKDF2 310000) and sent per request in `x-provider-key`. Never stored or logged server side. Keyed responses are `private, no-store`.
- **SSRF guard**: per-provider host allowlist plus `isSafePath` (`src/lib/providers.ts`). Upstream redirects are refused.
- Every integration is env gated. See `.env.example`.

## Where each source comes from

| Source | Access | Key |
|---|---|---|
| FRED | `fred:DFF` via adapter (JSON API with key; the website CSV is tried without one, but FRED refuses most of those) | needed in practice |
| ECB Data Portal | `ecb:EXR/D.USD.EUR.SP00.A` (SDMX-JSON) | none |
| RBA | `rba:F1/FIRMMCRTD` (table CSV) | none |
| ABS | `abs:CPI/1.10001.10.50.Q` (Data API, SDMX-CSV) | none |
| SEC EDGAR | `sec:AAPL/us-gaap/Assets?freq=Q` (XBRL companyconcept) | server `SEC_USER_AGENT` |
| FINRA | `finra:otcMarket/regShoDaily/short_ratio?symbol=AAPL` | none, or your `CLIENT_ID:CLIENT_SECRET` |
| Finnhub, Massive, Alpha Vantage | generic proxy `?path=` with your key | your key |
| CBOE | generic proxy `?path=`, daily VIX history | none |
| yfinance | `services/optimiser` (Cloud Run), last failover tier | server `SERVICE_TOKEN` |
| US Treasury daily rates | `ust:nominal/10_yr` (also `real`, `bill`, `long_term`, `real_long_term`), straight from home.treasury.gov CSV | none |
| Bank of England | `boe:IUDBEDR` (any IADB series code), IADB CSV from bankofengland.co.uk. Endpoint pattern follows public client libraries, not tested from the build sandbox | none |
| IMF | `imf:WEO/AUS.NGDP_RPCH.A` (WEO, ER or EER), SDMX CSV from api.imf.org. Forecast years are left out of single series | none |
| World Bank | `worldbank:AUS/NY.GDP.MKTP.KD.ZG` (country, indicator), yearly. Australian output is counted in years ending 30 June | none |
| BIS | `bis:WS_TC/Q.AU.H.A.M.770.A`, SDMX CSV from stats.bis.org | none |
| Eurostat | `eurostat:une_rt_m/geo=EA21&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT` (dataset, then one value for every part) | none |
| Bank of Canada | `boc:V39079` (Valet API) | none |
| OECD | `oecd:OECD.SDD.STES,DSD_STES@DF_CLI/AUS.M.LI.IX._Z.AA.IX._Z.H`, 60 downloads an hour | none |
| US EIA | `eia:PET.RWTC.D`. Asked straight from the browser (`src/lib/eia.ts`), because the EIA refuses servers | your free key |
| US BLS | `bls:LNS14000000`. 10 years and 25 requests a day without a key, 20 years and 500 a day with one | optional |
| US BEA | `bea:T10106/Q/A191RX` (table, A Q or M, series code). Dollar amounts are given in billions | your free key |
| EODHD | generic proxy `?path=/eod/IBM.US` with your free token. Free plan: 20 calls a day, 1 year of end of day history. Third bar source | your free token |
| OpenFIGI | POST `/v3/mapping` only. `/identifiers` page maps tickers, ISIN, CUSIP and SEDOL to FIGI | optional |
| Bond yield solver | `/bonds`, pure TypeScript in `src/lib/bond.ts`. Yield from price, price from yield, duration, convexity, DV01 | none |
| FinImpulse | generic proxy `?path=` for GET, plus POST to `/v1/histories` only. Bearer token. Free plan: 500 requests a month, 1 year of daily history | your free token |

Price sources in order: Massive, Alpha Vantage, FinImpulse, then yfinance if the service is configured. Quote sources: Finnhub, Alpha Vantage, FinImpulse, yfinance. Each chart shows a source pill with the attempt trail, and `/audit` lists every attempt.

## Two source verification

Where a free second source is set up, a series is checked against it and the result is shown next to it (`VerifyPill`). A match reads "Verified by two sources" when the two are independent, such as exchange rates set by two central banks. It reads "Matches, but not an independent check" when both start from the same publisher, or when independence is not confirmed. Each pair in `src/lib/check-pairs.ts` sets this in `origin`. Statuses are explicit: verified, minor differences, sources disagree, single source, second source failed, no overlapping dates. A missing or failed second source is never counted as agreement.

| Series | Checked against | Tolerance |
|---|---|---|
| RBA cash rate `rba:F1/FIRMMCRTD` | FRED `IRSTCI01AUM156N` (OECD call money rate, monthly), compared as monthly means | 0.30 percentage points |
| RBA AUD/USD `rba:F11.1/FXRUSD` | FRED `DEXUSAL` (Federal Reserve H.10) | 0.5% |
| ECB EUR/USD `ecb:EXR/D.USD.EUR.SP00.A` | FRED `DEXUSEU` (Federal Reserve H.10) | 0.5% |
| Daily bars | the first two of Massive, Alpha Vantage, FinImpulse that answer, closes on the last 60 shared dates | 0.5% |
| Quotes | the first two of Finnhub, Alpha Vantage, FinImpulse that answer | 1% |
| Treasury 10y, 2y, 3 month and real 10y `ust:` | FRED `DGS10`, `DGS2`, `DGS3MO`, `DFII10` | 0.02 percentage points. Both trace back to Treasury, so this catches transcription and transport errors only |
| BoE USD per GBP `boe:XUDLUSS` | FRED `DEXUSUK` (Federal Reserve H.10) | 0.5% |
| Euro area HICP `ecb:HICP/M.U2.N.000000.4D0.INX` | FRED `CP0000EZ19M086NEST` (Eurostat), as year on year % | 0.2 percentage points |
| BLS prices and jobs, BEA GDP and spending, EIA energy, BIS debt and house prices | the FRED copy of the same series | 0.1% or 0.05 percentage points (BIS 0.2). Same publisher, so this catches copying errors and late updates only |
| Bank of Canada AUD/CAD | RBA `F11.1/FXRCD` | 0.5% |
| Bank of Canada CAD/USD | FRED `DEXCAUS`, turned over | 0.5% |
| Canadian consumer prices | OECD, as year on year % | 0.1 percentage points |
| Euro area unemployment (Eurostat) | OECD | 0.15 percentage points |
| Australian unemployment (OECD) | RBA `H5/GLFSURSA` | 0.1 percentage points |
| US and Chinese growth (World Bank) | IMF | 0.3 percentage points |
| ABS, SEC, FINRA, BoE Bank Rate, other FRED series | no free independent second source configured, labelled "single source" | n/a |

Pairs live in `src/lib/check-pairs.ts`. `/api/verify` takes one `x-key-<source>` header per source, so no source receives another one's key. The FRED IDs were confirmed to exist and be fresh through the FRED connector. `/api/verify?ref=...` returns the series, its pair and the check.

## Free tiers only

Nothing here needs a paid plan. Local quota guard (`src/lib/quota.ts`, counted in AEST) stops calls before the free allowances run out: FinImpulse 500 a month, Alpha Vantage 25 a day, Massive 5 a minute, Finnhub 60 a minute. Because verification asks two sources per load, expect roughly 8 chart loads a day on Alpha Vantage alone. The provider's own counter is authoritative.

Price targets from yfinance run in `api/yf.py`, a small Vercel Python function, and do not need the optimiser service.

The optimiser service in `services/optimiser` is ready but not deployed. When deployed it uses Cloud Run with minimum instances 0, so it scales to zero and idles at no cost.

```
npm install
npm run typecheck && npm test && npm run build
```

FINRA data loads without a login. A saved `CLIENT_ID:CLIENT_SECRET` is used when it works, because FINRA's guide only describes access with one. FINRA terms limit use to non-commercial personal or professional purposes, with FINRA credited.

## Deploying

Vercel project `finresearch-dashboard` is connected to this repository and tracks `claude/busy-cerf-kpus5t` for production. Every push to that branch builds and deploys.

Server variables (Vercel, all environments): `SEC_USER_AGENT` (a name and contact for SEC fair access), optional `CLERK_SECRET_KEY`, `SENTRY_AUTH_TOKEN`, `OPTIMISER_URL`, `SERVICE_TOKEN`, `NEXT_PUBLIC_SERVICE_ENABLED`. Provider keys (Finnhub, Massive, Alpha Vantage, FinImpulse, EODHD, FRED, FINRA, OpenFIGI, EIA, BLS, BEA) are entered in the Vault page and never stored on the server.

## Analysis pages

All calculations run in the browser. Each page opens with a plain verdict and its numbers, and keeps tables and sources below.

PostHog events go through `src/app/ph`, which leaves out cookies and login headers. Replies from the data proxy are sandboxed, so a source's web page cannot run on this site.

| Page | What it does |
|---|---|
| Portfolio lab | Risk statistics, efficient frontier, minimum variance, best Sharpe, risk parity, backtest, correlation |
| Yield curve | US Treasury par curve, spreads, bond price off bootstrapped zero rates |
| Compare | Two series on monthly averages: correlation, regression, rolling correlation. A series that never changes gives no result |
| Short selling | FINRA short volume, short interest and days to cover (address `/market-structure`) |
| Valuation | Discounted cash flow prefilled from SEC filings |
| Market sentiment | Verdict, takeaways and direction from the VIX (CBOE), sector funds (yfinance), the Treasury curve, hedge fund futures positions (CFTC) and a 0 to 100 score from FRED |
| Currency value | Two pairs, each with the current rate (RBA, then ECB, then IMF monthly) and the fair rate implied by the IMF staff gaps and by purchasing power. The staff gaps are a table in `src/lib/imf.ts` from the 2026 External Sector Report. Replace it when the next yearly report is out |
| US economy | Recession signals, inflation, housing, jobs, growth, rates and debt from FRED, with Treasury rates checked against the US Treasury |
| Consumer health | Takeaways, direction and our own 0 to 100 scores (latest 10 year window) for US everyday finances and credit from FRED, and Australia from RBA tables |
| Fundamentals | Analyst price targets from FinImpulse, Alpha Vantage and yfinance (the `api/yf.py` Python function on Vercel, unofficial Yahoo data, no key) |
