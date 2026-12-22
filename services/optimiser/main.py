"""Optimiser service: Riskfolio-Lib portfolio optimisation and a yfinance fallback for prices.

Runs on Cloud Run with min instances 0. It never receives provider API keys: the dashboard fetches prices
itself and sends only a returns matrix. Every route except /health needs the X-Service-Token header.
Riskfolio-Lib (c) Dany Cajas, BSD-3-Clause. yfinance is an unofficial Yahoo client with its own terms and no
uptime promise, so it is a last-tier fallback only.
"""

import hmac
import math
import os
from typing import Literal

import numpy as np
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from pydantic import BaseModel, Field, model_validator

app = FastAPI(title="optimiser", docs_url=None, redoc_url=None, openapi_url=None)

MAX_ASSETS = 40
MIN_ROWS = 30
MAX_ROWS = 5000
TRADING_DAYS = 252


def require_token(x_service_token: str | None = Header(default=None)) -> None:
    token = os.environ.get("SERVICE_TOKEN")
    if not token:
        raise HTTPException(503, "SERVICE_TOKEN is not set on the service.")
    if not x_service_token or not hmac.compare_digest(x_service_token.encode(), token.encode()):
        raise HTTPException(401, "Bad or missing service token.")


class OptimiseRequest(BaseModel):
    columns: list[str] = Field(min_length=2, max_length=MAX_ASSETS)
    dates: list[str] = Field(min_length=MIN_ROWS, max_length=MAX_ROWS)
    data: list[list[float]] = Field(min_length=MIN_ROWS, max_length=MAX_ROWS)
    model: Literal["Classic", "HRP"] = "Classic"
    rm: Literal["MV", "MAD", "CVaR", "CDaR"] = "MV"
    obj: Literal["MinRisk", "Utility", "Sharpe", "MaxRet"] = "Sharpe"
    rf: float = Field(default=0.0, ge=-0.1, le=0.5, description="Per-period risk free rate")
    max_weight: float | None = Field(default=None, gt=0, le=1)

    @model_validator(mode="after")
    def shape(self):
        if len(set(self.columns)) != len(self.columns):
            raise ValueError("Duplicate column names.")
        if not (len(self.dates) == len(self.data)):
            raise ValueError("dates and data must have the same length.")
        n = len(self.columns)
        for row in self.data:
            if len(row) != n or not all(math.isfinite(v) and abs(v) < 1 for v in row):
                raise ValueError("Every row needs one finite daily return (absolute value under 1) per column.")
        return self


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/optimise", dependencies=[Depends(require_token)])
def optimise(req: OptimiseRequest) -> dict:
    import riskfolio as rp  # imported lazily so cold starts answer /health quickly

    returns = pd.DataFrame(req.data, index=pd.to_datetime(req.dates), columns=req.columns)
    try:
        if req.model == "HRP":
            port = rp.HCPortfolio(returns=returns)
            w = port.optimization(model="HRP", codependence="pearson", rm=req.rm if req.rm != "CDaR" else "MV",
                                  rf=req.rf, linkage="ward", leaf_order=True)
        else:
            port = rp.Portfolio(returns=returns)
            if req.max_weight is not None:
                if req.max_weight * len(req.columns) < 1:
                    raise HTTPException(422, "max_weight times the number of assets must be at least 1.")
                port.upperlng = req.max_weight
            port.assets_stats(method_mu="hist", method_cov="hist")
            w = port.optimization(model="Classic", rm=req.rm, obj=req.obj, rf=req.rf, l=2, hist=True)
    except HTTPException:
        raise
    except Exception as e:  # solver or data failure: report it, do not hide it
        raise HTTPException(422, f"Optimisation failed: {type(e).__name__}: {e}") from None
    if w is None or w.empty:
        raise HTTPException(422, "The solver found no feasible portfolio for these inputs.")
    weights = w.iloc[:, 0].astype(float)
    mu = returns.mean().to_numpy()
    cov = returns.cov().to_numpy()
    wv = weights.reindex(req.columns).to_numpy()
    ret = float(wv @ mu) * TRADING_DAYS
    vol = float(math.sqrt(max(wv @ cov @ wv, 0.0))) * math.sqrt(TRADING_DAYS)
    return {
        "weights": {k: round(float(v), 6) for k, v in weights.items()},
        "annual_return": round(ret, 6),
        "annual_volatility": round(vol, 6),
        "return_to_risk": round(ret / vol, 6) if vol > 0 else None,
        "observations": len(returns),
        "model": req.model, "rm": req.rm, "obj": req.obj if req.model == "Classic" else None,
        "attribution": "Riskfolio-Lib (Dany Cajas), BSD-3-Clause.",
    }


def _ticker(symbol: str):
    import yfinance as yf

    return yf.Ticker(symbol)


@app.get("/history", dependencies=[Depends(require_token)])
def history(symbol: str = Query(pattern=r"^[A-Za-z0-9.\-^=]{1,15}$")) -> dict:
    try:
        df = _ticker(symbol).history(period="2y", auto_adjust=True)
    except Exception as e:
        raise HTTPException(502, f"yfinance failed: {type(e).__name__}: {e}") from None
    if df is None or df.empty:
        return {"bars": [], "source": "yfinance"}
    bars = [{"time": ts.strftime("%Y-%m-%d"), "open": float(r.Open), "high": float(r.High), "low": float(r.Low),
             "close": float(r.Close), "volume": float(r.Volume)} for ts, r in df.iterrows()]
    return {"bars": bars, "source": "yfinance"}


@app.get("/quote", dependencies=[Depends(require_token)])
def quote(symbol: str = Query(pattern=r"^[A-Za-z0-9.\-^=]{1,15}$")) -> dict:
    try:
        fi = _ticker(symbol).fast_info
        price, prev = float(fi["lastPrice"]), float(fi["previousClose"])
    except Exception as e:
        raise HTTPException(502, f"yfinance failed: {type(e).__name__}: {e}") from None
    if not (np.isfinite(price) and np.isfinite(prev)) or prev == 0:
        return {"quote": None, "source": "yfinance"}
    return {"quote": {"price": price, "change": price - prev, "changePct": (price / prev - 1) * 100, "prevClose": prev}, "source": "yfinance"}


@app.get("/targets", dependencies=[Depends(require_token)])
def targets(symbol: str = Query(pattern=r"^[A-Za-z0-9.\-^=]{1,15}$")) -> dict:
    try:
        raw = _ticker(symbol).analyst_price_targets or {}
    except Exception as e:
        raise HTTPException(502, f"yfinance failed: {type(e).__name__}: {e}") from None
    clean = {}
    for k in ("current", "low", "high", "mean", "median"):
        v = raw.get(k)
        clean[k] = float(v) if isinstance(v, (int, float)) and math.isfinite(v) and v > 0 else None
    return {"targets": clean if any(clean.values()) else None, "source": "yfinance"}
