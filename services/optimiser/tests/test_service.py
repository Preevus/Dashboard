import os
import sys

import numpy as np
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ["SERVICE_TOKEN"] = "test-token"
import main  # noqa: E402

client = TestClient(main.app)
H = {"X-Service-Token": "test-token"}


def payload(n_assets=4, rows=250, **kw):
    rng = np.random.default_rng(7)
    cols = list("ABCDEFGH")[:n_assets]
    data = rng.normal(0.0005, 0.01, (rows, n_assets)).tolist()
    dates = [str(d.date()) for d in __import__("pandas").bdate_range("2025-01-01", periods=rows)]
    return {"columns": cols, "dates": dates, "data": data, **kw}


def test_health_needs_no_token():
    assert client.get("/health").json() == {"ok": True}


@pytest.mark.parametrize("headers", [{}, {"X-Service-Token": "wrong"}])
def test_rejects_bad_token(headers):
    assert client.post("/optimise", json=payload(), headers=headers).status_code == 401
    assert client.get("/quote?symbol=AAPL", headers=headers).status_code == 401


def test_classic_sharpe_weights_sum_to_one():
    r = client.post("/optimise", json=payload(), headers=H)
    assert r.status_code == 200, r.text
    b = r.json()
    assert abs(sum(b["weights"].values()) - 1) < 1e-4
    assert set(b["weights"]) == set("ABCD")


def test_hrp_runs():
    r = client.post("/optimise", json=payload(model="HRP", rm="MV"), headers=H)
    assert r.status_code == 200, r.text
    assert abs(sum(r.json()["weights"].values()) - 1) < 1e-4


def test_max_weight_cap_is_applied():
    r = client.post("/optimise", json=payload(model="Classic", rm="MV", obj="MinRisk", max_weight=0.3), headers=H)
    assert r.status_code == 200, r.text
    assert max(r.json()["weights"].values()) <= 0.3 + 1e-4


@pytest.mark.parametrize("bad", [
    {"model": "Nope"}, {"rm": "Nope"}, {"columns": ["A"]}, {"max_weight": 0},
])
def test_validation_rejects(bad):
    assert client.post("/optimise", json={**payload(), **bad}, headers=H).status_code == 422


def test_rejects_non_finite_and_ragged_rows():
    p = payload()
    p["data"][3][1] = 5.0
    assert client.post("/optimise", json=p, headers=H).status_code == 422
    p = payload()
    p["data"][3] = p["data"][3][:2]
    assert client.post("/optimise", json=p, headers=H).status_code == 422


def test_infeasible_cap_is_reported():
    r = client.post("/optimise", json=payload(max_weight=0.1), headers=H)
    assert r.status_code == 422 and "max_weight" in r.text


def test_symbol_pattern_is_enforced():
    assert client.get("/history?symbol=../etc", headers=H).status_code == 422


def test_quote_and_history_with_fake_yfinance(monkeypatch):
    import pandas as pd

    class Fake:
        fast_info = {"lastPrice": 110.0, "previousClose": 100.0}

        def history(self, **_):
            return pd.DataFrame({"Open": [1.0], "High": [2.0], "Low": [0.5], "Close": [1.5], "Volume": [10]}, index=pd.to_datetime(["2026-12-18"]))

    monkeypatch.setattr(main, "_ticker", lambda s: Fake())
    q = client.get("/quote?symbol=AAPL", headers=H).json()["quote"]
    assert q["changePct"] == pytest.approx(10.0)
    assert client.get("/history?symbol=AAPL", headers=H).json()["bars"][0]["close"] == 1.5


def test_targets_cleans_yfinance_values(monkeypatch):
    class T:
        analyst_price_targets = {"current": 10.0, "low": 8, "high": float("nan"), "mean": 12.5}

    monkeypatch.setattr(main, "_ticker", lambda s: T())
    monkeypatch.setenv("SERVICE_TOKEN", "t")
    r = TestClient(main.app).get("/targets?symbol=AAPL", headers={"x-service-token": "t"})
    assert r.json()["targets"] == {"current": 10.0, "low": 8.0, "high": None, "mean": 12.5, "median": None}
