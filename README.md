# Equity Desk

An end-of-day stock research dashboard. Open `docs/index.html` for the offline demo.
The three demo symbols and their prices are synthetic.

## Import NSE data without a brokerage account

Use **Import CSV or snapshot** to open an NSE historical equity CSV or a CSV
with Date, Open, High, Low, Close and Volume columns. Include Symbol when a file
contains multiple stocks. NSE EQ rows are used when a Series column is present.
A short file can draw a chart. Use at least 220 completed, recent trading
sessions for the signal and scenarios. Imports are processed in your browser.

## Private market data via Upstox

Use Python 3.10 or newer. Set `UPSTOX_TOKEN` in your local shell environment using an
Upstox token authorized for market data. Look up the stock's instrument key in the
[Upstox instrument list](https://upstox.com/developer/api-documentation/instruments/).

```sh
python research.py --symbol RELIANCE --instrument 'NSE_EQ|INE002A01018'
```

Open the dashboard and choose **Import CSV or snapshot** to load
`private/stock.json`. The browser reads the file locally and makes no upload.
Keep broker data in the ignored `private/` directory. Run the command again to refresh.
The provider request uses completed days through yesterday in India.

## Method

The signal scores the 50- and 200-day trend, 20-session return confirmed by volume,
and the historical upside-to-downside ratio. A total of two or more yields Buy,
minus two or less yields Sell, and intermediate scores yield Hold. Stale data
yields Insufficient data. Fundamentals and filings currently display Unavailable.

The 20-session scenarios apply historical 10th, 50th, and 90th percentile returns
to the last close. Coverage reports how many of the latest non-overlapping
evaluation windows ended within the range, with only prior data available at each
forecast. This small sample does not establish out-of-sample trading performance.
The MVP uses deterministic explanations and does not call an LLM.

## GitHub Pages

Commit the source and enable **Settings → Pages → Deploy from a branch**. Select
`main` and `/docs`. The hosted site serves only the synthetic demo by default.
For local demo regeneration run `python research.py --demo`.
