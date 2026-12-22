"""Vercel Python function: analyst price targets from Yahoo Finance through yfinance. GET /api/yf?symbol=IBM

yfinance is unofficial and not affiliated with Yahoo. It takes no key and no provider key is ever sent here.
"""
import json
import math
import re
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

SYMBOL = re.compile(r"[A-Za-z0-9.\-^=]{1,15}")
KEYS = ("current", "low", "high", "mean", "median")


def clean(raw):
    """Keep only positive finite numbers. None when nothing usable came back."""
    out = {}
    for k in KEYS:
        v = (raw or {}).get(k)
        out[k] = float(v) if isinstance(v, (int, float)) and math.isfinite(v) and v > 0 else None
    return out if any(out.values()) else None


def fetch(symbol):
    import yfinance as yf  # imported here so a bad request never pays for loading pandas

    yf.set_tz_cache_location("/tmp/yf")  # the only writable directory in a function
    return yf.Ticker(symbol).analyst_price_targets


def respond(path):
    symbol = parse_qs(urlparse(path).query).get("symbol", [""])[0].strip().upper()
    if not SYMBOL.fullmatch(symbol):
        return 400, {"error": "bad_symbol", "message": "Invalid symbol."}
    try:
        targets = clean(fetch(symbol))
    except Exception as e:  # Yahoo blocks, rate limits and layout changes all surface here
        return 502, {"error": "yfinance_failed", "message": f"yfinance failed: {type(e).__name__}: {e}"[:300]}
    return 200, {"targets": targets, "source": "yfinance"}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status, body = respond(self.path)
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        # Successful answers are cached at the edge to limit how often Yahoo is called.
        self.send_header("Cache-Control", "public, s-maxage=3600" if status == 200 and body["targets"] else "no-store")
        self.end_headers()
        self.wfile.write(data)
