"use strict";

function importNseCsv(content) {
  // NSE exports quote formatted numbers and may add whitespace to headings.
  const records = content.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim()).map(line =>
    (line.match(/"(?:[^"]|"")*"|[^,]+|(?<=,)(?=,|$)|^(?=,)/g) || []).map(field =>
      field.trim().replace(/^"|"$/g, "").trim()));
  if (!records.length) throw new Error("The CSV is empty.");
  const headings = records.shift().map(field => field.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const column = (...names) => headings.findIndex(heading => names.includes(heading));
  const dateIndex = column("date", "traddt", "timestamp");
  const symbolIndex = column("symbol", "tckrsymb");
  const seriesIndex = column("series", "sctysrs");
  const numeric = [
    column("open", "openprice", "opnpric"),
    column("high", "highprice", "hghpric"),
    column("low", "lowprice", "lwpric"),
    column("close", "closeprice", "clspric"),
    column("volume", "totaltradedquantity", "tottrdqty", "ttltradgvol", "noofshares"),
  ];
  if ([dateIndex, ...numeric].includes(-1)) throw new Error("CSV needs Date, Open, High, Low, Close and Volume columns.");
  const groups = new Map();
  for (const row of records) {
    if (seriesIndex >= 0 && row[seriesIndex]?.toUpperCase() !== "EQ") continue;
    const symbol = row[symbolIndex] || "Imported stock";
    const rawDate = row[dateIndex] || "";
    const parsed = new Date(rawDate.replace(/^(\d{1,2})-([a-z]{3})-(\d{4})$/i, "$2 $1 $3 UTC"));
    if (!Number.isFinite(parsed.getTime()) || !/^(?:\d{4}-\d{2}-\d{2}|\d{1,2}-[a-z]{3}-\d{4})$/i.test(rawDate)) {
      throw new Error("Use YYYY-MM-DD or DD-MMM-YYYY dates.");
    }
    const values = numeric.map(i => row[i]?.trim() ? Number(row[i].replace(/,/g, "")) : NaN);
    const [open, high, low, close, volume] = values;
    if (!values.every(Number.isFinite) || low <= 0 || volume < 0 || high < Math.max(open, close) || low > Math.min(open, close)) {
      throw new Error("Invalid price or volume in " + symbol + " on " + rawDate + ".");
    }
    if (!groups.has(symbol)) groups.set(symbol, new Map());
    const day = parsed.toISOString().slice(0, 10);
    if (groups.get(symbol).has(day)) throw new Error("Duplicate session for " + symbol + " on " + day + ".");
    groups.get(symbol).set(day, [day, ...values]);
  }
  if (!groups.size) throw new Error("The CSV contains no NSE equity rows.");
  return Array.from(groups, ([symbol, records]) => assessNseCandles(symbol, [...records.values()].sort((a, b) => a[0].localeCompare(b[0]))));
}

function assessNseCandles(symbol, candles) {
  const closes = candles.map(row => row[4]);
  const close = closes.at(-1);
  const asOf = candles.at(-1)[0];
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const checks = [
    ["Trend", "Unavailable", "Requires at least 200 sessions."],
    ["Momentum & volume", "Unavailable", "Requires at least 21 sessions."],
    ["Fundamentals & valuation", "Unavailable", "The price CSV contains trading data."],
    ["News & filings", "Unavailable", "The price CSV contains trading data."],
    ["Risk & price scenarios", "Unavailable", "Requires at least 220 sessions."],
  ];
  const labels = ["Bearish", "Mixed", "Bullish"];
  let score = 0;
  let scenarios = [null, null, null];
  let validation = [0, 0];
  if (closes.length >= 200) {
    const sma50 = mean(closes.slice(-50));
    const sma200 = mean(closes.slice(-200));
    const trend = close > sma50 && sma50 > sma200 ? 1 : close < sma50 && sma50 < sma200 ? -1 : 0;
    score += trend;
    checks[0] = ["Trend", labels[trend + 1], "50-day average ₹" + sma50.toFixed(2) + ". 200-day average ₹" + sma200.toFixed(2) + "."];
  }
  if (closes.length >= 21) {
    const returns = close / closes.at(-21) - 1;
    const volumeAverage = mean(candles.slice(-21, -1).map(row => row[5]));
    const volumeRatio = volumeAverage ? candles.at(-1)[5] / volumeAverage : 0;
    const flow = Math.abs(returns) >= .03 && volumeRatio >= 1.2 ? Math.sign(returns) : 0;
    score += flow;
    checks[1] = ["Momentum & volume", labels[flow + 1], "20-session return " + (returns * 100).toFixed(1) + "%. Latest volume " + volumeRatio.toFixed(2) + "× its prior 20-session average."];
  }
  if (closes.length >= 220) {
    const band = history => {
      const samples = [];
      for (let i = history.length - 1; i >= 20; i -= 20) samples.push(history[i] / history[i - 20] - 1);
      samples.sort((a, b) => a - b);
      return [.1, .5, .9].map(p => {
        const rank = p * (samples.length - 1);
        const left = Math.floor(rank);
        const interpolated = samples[left] + (samples[Math.ceil(rank)] - samples[left]) * (rank - left);
        return Math.round(history.at(-1) * (1 + interpolated) * 100) / 100;
      });
    };
    scenarios = band(closes);
    const upside = scenarios[2] / close - 1;
    const downside = 1 - scenarios[0] / close;
    const risk = upside > 0 && downside > 0 && upside / downside >= 1.5 ? 1 : scenarios[1] < close ? -1 : 0;
    score += risk;
    checks[4] = ["Risk & price scenarios", labels[risk + 1], "Historical 10th-to-90th percentile range across 20-session returns."];
    for (let i = Math.max(220, closes.length - 120); i + 20 <= closes.length; i += 20) {
      const [bear, , bull] = band(closes.slice(0, i));
      validation[0] += Number(bear <= closes[i + 19] && closes[i + 19] <= bull);
      validation[1] += 1;
    }
  }
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata", year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(new Date());
  const dateParts = Object.fromEntries(today.map(part => [part.type, part.value]));
  const age = Date.parse(dateParts.year + "-" + dateParts.month + "-" + dateParts.day) - Date.parse(asOf);
  const signal = closes.length < 220 || age > 5 * 86400000 || age < 0 ? "Insufficient data" : score >= 2 ? "Buy" : score <= -2 ? "Sell" : "Hold";
  return {symbol, asOf, signal, scenarios, validation, checks, source:"Imported daily CSV", candles:candles.slice(-125)};
}
