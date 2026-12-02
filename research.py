"""Build demo snapshots or a private snapshot from Upstox daily candles."""
import argparse
import json
import math
import os
import random
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import mean
from urllib.parse import quote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

HORIZON = 20
ROOT = Path(__file__).resolve().parent


def request_json(url, token, body=None):
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = Request(url, data=None if body is None else json.dumps(body).encode(), headers=headers)
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def candles_for(key):
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    end = today - timedelta(days=1)
    start = end - timedelta(days=730)
    url = f"https://api.upstox.com/v3/historical-candle/{quote(key, safe='')}/days/1/{end}/{start}"
    candles = request_json(url, os.environ["UPSTOX_TOKEN"])["data"]["candles"]
    return sorted([[row[0][:10], *row[1:6]] for row in candles])


def demo_candles(seed, price, drift):
    rng = random.Random(seed)
    day = date(2024, 1, 1)
    rows = []
    while len(rows) < 450:
        if day.weekday() < 5:
            opening = price * math.exp(rng.gauss(0, .004))
            price = opening * math.exp(rng.gauss(drift, .013))
            high = max(price, opening) * (1 + rng.uniform(.001, .013))
            low = min(price, opening) * (1 - rng.uniform(.001, .013))
            rows.append([day.isoformat(), *map(lambda n: round(n, 2), (opening, high, low, price)), rng.randint(600000, 2400000)])
        day += timedelta(days=1)
    return rows


def quantile(values, p):
    ordered = sorted(values)
    index = p * (len(ordered) - 1)
    left = int(index)
    return ordered[left] + (ordered[min(left + 1, len(ordered) - 1)] - ordered[left]) * (index - left)


def scenario(closes):
    # Non-overlapping historical 20-session returns known at the forecast date.
    returns = [closes[i] / closes[i-HORIZON] - 1 for i in range(len(closes)-1, HORIZON-1, -HORIZON)]
    if len(returns) < 10:
        return None
    return [round(closes[-1] * (1 + quantile(returns, p)), 2) for p in (.1, .5, .9)]


def assess(symbol, rows, demo=False):
    if len({r[0] for r in rows}) != len(rows) or any(
        not all(math.isfinite(x) and x > 0 for x in row[1:5]) or row[5] < 0 for row in rows
    ):
        raise ValueError("Invalid or duplicate candles received.")
    closes = [r[4] for r in rows]
    if len(closes) < 220:
        raise ValueError("At least 220 completed sessions are required.")
    close = closes[-1]
    avg50 = mean(closes[-50:])
    avg200 = mean(closes[-200:])
    trend = 1 if close > avg50 > avg200 else -1 if close < avg50 < avg200 else 0
    momentum = close / closes[-21] - 1
    average_volume = mean(r[5] for r in rows[-21:-1])
    volume = rows[-1][5] / average_volume if average_volume else 0
    flow = (1 if momentum > 0 else -1) if abs(momentum) >= .03 and volume >= 1.2 else 0
    bear, base, bull = scenario(closes)
    upside, downside = bull / close - 1, 1 - bear / close
    ratio = upside / downside if upside > 0 and downside > 0 else None
    risk = 1 if ratio is not None and ratio >= 1.5 else -1 if base < close else 0
    stale = not demo and (datetime.now(ZoneInfo("Asia/Kolkata")).date() - date.fromisoformat(rows[-1][0])).days > 5
    score = trend + flow + risk
    signal = "Insufficient data" if stale else "Buy" if score >= 2 else "Sell" if score <= -2 else "Hold"
    checks = [
        ["Trend", ["Bearish", "Mixed", "Bullish"][trend + 1], f"50-day average ₹{avg50:,.2f}. 200-day average ₹{avg200:,.2f}."],
        ["Momentum & volume", ["Bearish", "Mixed", "Bullish"][flow + 1], f"20-session return {momentum:+.1%}. Latest volume {volume:.2f}× its prior 20-session average."],
        ["Fundamentals & valuation", "Unavailable", "Financial statements and peer valuations are outside this snapshot."],
        ["News & filings", "Unavailable", "Company announcements and news are outside this snapshot."],
        ["Risk & price scenarios", ["Bearish", "Mixed", "Bullish"][risk + 1], f"Historical scenarios imply {upside:+.1%} at the 90th percentile and {-downside:+.1%} at the 10th percentile."],
    ]
    earlier = max(220, len(closes) - 120)
    pairs = [(scenario(closes[:i]), closes[i + HORIZON - 1]) for i in range(earlier, len(closes)-HORIZON+1, HORIZON)]
    hits = sum(band[0] <= actual <= band[2] for band, actual in pairs)
    return {
        "symbol": symbol, "source": "Synthetic demo" if demo else "Upstox daily candles",
        "asOf": rows[-1][0], "demo": demo, "signal": signal, "scenarios": [bear, base, bull],
        "checks": checks, "validation": [hits, len(pairs)], "candles": rows[-125:],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--symbol")
    parser.add_argument("--instrument")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.demo:
        result = [assess(symbol, demo_candles(seed, price, drift), demo=True) for symbol, seed, price, drift in [
            ("DEMO-A", 19, 1000, .001), ("DEMO-B", 44, 2700, -.001), ("DEMO-C", 55, 1550, 0),
        ]]
        output = args.output or ROOT / "docs" / "demo.js"
        output.write_text("window.DEMO_STOCKS = " + json.dumps(result, separators=(",", ":")) + ";\n")
        return
    if not (args.symbol and args.instrument):
        parser.error("Supply --symbol and --instrument, or choose --demo.")
    output = args.output or ROOT / "private" / "stock.json"
    if output.resolve().is_relative_to((ROOT / "docs").resolve()):
        parser.error("Keep broker data outside the public docs directory.")
    result = [assess(args.symbol.upper(), candles_for(args.instrument))]
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2))
    print(f"Saved {output}")


if __name__ == "__main__":
    main()
