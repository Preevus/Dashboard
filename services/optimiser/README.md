# optimiser

FastAPI service for the dashboard: Riskfolio-Lib portfolio optimisation (`POST /optimise`) and a yfinance last-tier price fallback (`GET /history`, `GET /quote`) and analyst price targets (`GET /targets`). It receives returns matrices and symbols only. It never receives provider API keys.

Every route except `/health` needs the `X-Service-Token` header, compared in constant time with the `SERVICE_TOKEN` env var. The Next route `/api/service/[action]` adds the token server side.

## Test

```
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -I -m pytest -q tests
```

## Deploy (scales to zero)

Cloud Run bills request-based by default and, with min instances 0, charges nothing while idle ([docs](https://docs.cloud.google.com/run/docs/configuring/min-instances)). Set it explicitly so a later change cannot leave one running:

```
gcloud run deploy optimiser --source services/optimiser \
  --project connector-for-fred-and-tfd --region australia-southeast1 \
  --min-instances 0 --max-instances 2 --concurrency 4 --memory 2Gi --timeout 120 \
  --allow-unauthenticated --set-env-vars SERVICE_TOKEN=<long random string>
```

`--allow-unauthenticated` is paired with the token check above. Use Secret Manager for the token in production. Then set `OPTIMISER_URL` (the service URL) and the same `SERVICE_TOKEN` in Vercel, plus `NEXT_PUBLIC_SERVICE_ENABLED=1` to add yfinance to the failover chain.

## Notes

- The Dockerfile drops vectorbt, numba, llvmlite and plotly after install (1.1 GB to 878 MB, verified to still optimise). The Docker build itself has not been run.
- yfinance is an unofficial Yahoo client. Yahoo may block cloud IP ranges and its terms apply. Treat it as a fallback only.
- Riskfolio-Lib is by Dany Cajas, BSD-3-Clause.
