"""Vercel Python function for Yahoo Finance data through yfinance.

GET /api/yf?symbol=IBM   analyst price targets
GET /api/yf?sectors=1    recent daily bars for the 11 S&P 500 sector funds

yfinance is unofficial and not affiliated with Yahoo. It takes no key and no provider key is ever sent here.
"""
import json
import math
import re
from datetime import datetime
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

SYMBOL = re.compile(r"[A-Za-z0-9.\-^=]{1,15}")
SECTORS = ("XLB", "XLC", "XLE", "XLF", "XLI", "XLK", "XLP", "XLRE", "XLU", "XLV", "XLY")
BARS = 80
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


def last_complete(now):
    """The current US session is left out until it has closed, because its volume is still building."""
    return now.strftime("%Y-%m-%d") if (now.hour, now.minute) >= (16, 30) else None


def bars(frame, now):
    """[date, high, low, close, volume] rows, oldest first, with incomplete rows dropped."""
    today, done, out = now.strftime("%Y-%m-%d"), last_complete(now), []
    for when, row in frame.iterrows():
        day = when.strftime("%Y-%m-%d")
        vals = [float(row[k]) for k in ("High", "Low", "Close", "Volume")]
        if all(math.isfinite(v) and v > 0 for v in vals) and (day < today or day == done):
            out.append([day, *vals])
    return out[-BARS:]


def fetch_sectors():
    import yfinance as yf

    yf.set_tz_cache_location("/tmp/yf")
    df = yf.download(list(SECTORS), period="6mo", interval="1d", auto_adjust=False, group_by="ticker", progress=False)
    now = datetime.now(ZoneInfo("America/New_York"))
    return {s: b for s in SECTORS if s in df.columns.get_level_values(0) and (b := bars(df[s], now))}


def respond(path):
    query = parse_qs(urlparse(path).query)
    if query.get("sectors") == ["1"]:
        try:
            found = fetch_sectors()
        except Exception as e:
            return 502, {"error": "yfinance_failed", "message": f"yfinance failed: {type(e).__name__}: {e}"[:300]}
        if not found:
            return 502, {"error": "yfinance_failed", "message": "Yahoo returned no sector prices. Try again later."}
        return 200, {"sectors": found, "complete": len(found) == len(SECTORS), "source": "yfinance"}
    symbol = query.get("symbol", [""])[0].strip().upper()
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
        self.send_header("Cache-Control", "public, s-maxage=3600" if status == 200 and (body.get("targets") or body.get("complete")) else "no-store")
        self.end_headers()
        self.wfile.write(data)
