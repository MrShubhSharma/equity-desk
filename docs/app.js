"use strict";
const el = id => document.getElementById(id);
const currency = new Intl.NumberFormat("en-IN", {style:"currency", currency:"INR"});
let stocks = window.DEMO_STOCKS;
let visible = [];
const chart = el("candles");
const context = chart.getContext("2d");

function draw() {
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  chart.width = width * dpr;
  chart.height = height * dpr;
  context.scale(dpr, dpr);
  const plotWidth = Math.max(1, width - 67);
  const high = Math.max(...visible.map(row => row[2]));
  const low = Math.min(...visible.map(row => row[3]));
  const padding = (high - low || high * .01) * .06;
  const span = high - low + 2 * padding;
  const y = value => 10 + (high + padding - value) / span * (height - 37);
  const step = plotWidth / visible.length;
  context.font = "11px system-ui";
  context.fillStyle = "#a1b0c1";
  for (let index = 0; index < 5; index++) {
    const value = high + padding - span * index / 4;
    const level = y(value);
    context.strokeStyle = "#263445";
    context.beginPath();
    context.moveTo(0, level);
    context.lineTo(plotWidth, level);
    context.stroke();
    context.fillText(value.toLocaleString("en-IN", {maximumFractionDigits: 1}), plotWidth + 5, level + 4);
  }
  context.fillText(visible[0][0], 0, height - 5);
  context.fillText(visible.at(-1)[0], Math.max(0, plotWidth - 70), height - 5);
  visible.forEach(([, open, top, bottom, close], index) => {
    const x = (index + .5) * step;
    context.fillStyle = context.strokeStyle = close >= open ? "#52dfb3" : "#ff8d99";
    context.beginPath();
    context.moveTo(x, y(top));
    context.lineTo(x, y(bottom));
    context.stroke();
    const size = Math.max(1, step * .62);
    context.fillRect(x - size / 2, Math.min(y(open), y(close)), size, Math.max(1, Math.abs(y(open) - y(close))));
  });
}

function render() {
  const stock = stocks[Number(el("stock").value)];
  const latest = stock.candles.at(-1);
  el("source").textContent = stock.source + " · As of " + stock.asOf;
  el("symbol").textContent = stock.symbol;
  el("close").textContent = currency.format(latest[4]);
  el("signal").textContent = stock.signal;
  el("signal").className = stock.signal === "Buy" ? "bull" : stock.signal === "Sell" ? "bear" : "";
  const actions = {
    Buy: "The technical rules favor researching an entry.",
    Hold: "Wait for clearer evidence before buying or selling.",
    Sell: "Avoid a fresh entry. If you hold it, review the reasons to exit.",
    "Insufficient data": "Import at least 220 recent daily sessions to calculate a current signal.",
  };
  el("action").textContent = actions[stock.signal];
  el("scenarios").replaceChildren(...["Bear · P10", "Base · P50", "Bull · P90"].map((name, index) => {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const value = document.createElement("dd");
    label.textContent = name;
    value.textContent = stock.scenarios[index] === null ? "—" : currency.format(stock.scenarios[index]);
    row.append(label, value);
    return row;
  }));
  const [hits, total] = stock.validation;
  el("validation").textContent = total ? "Historical range coverage: " + hits + " of " + total + " recent 20-session windows." : "Historical range coverage unavailable.";
  el("checks").replaceChildren(...stock.checks.map(([title, result, detail]) => {
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    const status = document.createElement("span");
    const copy = document.createElement("p");
    heading.textContent = title;
    status.textContent = result;
    status.className = result === "Bullish" ? "bull" : result === "Bearish" ? "bear" : "";
    copy.textContent = detail;
    copy.className = "muted";
    item.append(heading, status, copy);
    return item;
  }));
  visible = stock.candles.slice(-Number(el("period").value));
  el("quote").textContent = "Hover over a candle to see its daily values.";
  draw();
}

function setStocks(data) {
  stocks = data;
  el("stock").replaceChildren(...stocks.map((stock, index) => new Option(stock.symbol, index)));
  render();
}

function validSnapshot(data) {
  const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return Array.isArray(data) && data.length > 0 && data.every(stock =>
    stock && typeof stock.symbol === "string" && typeof stock.source === "string" && date(stock.asOf) &&
    ["Buy", "Hold", "Sell", "Insufficient data"].includes(stock.signal) &&
    Array.isArray(stock.scenarios) && stock.scenarios.length === 3 && stock.scenarios.every(value => Number.isFinite(value) && value > 0) &&
    Array.isArray(stock.validation) && stock.validation.length === 2 && stock.validation.every(value => Number.isInteger(value) && value >= 0) &&
    Array.isArray(stock.checks) && stock.checks.length === 5 && stock.checks.every(row => Array.isArray(row) && row.length === 3 && row.every(value => typeof value === "string")) &&
    Array.isArray(stock.candles) && stock.candles.length > 0 && stock.candles.every(row =>
      Array.isArray(row) && row.length === 6 && date(row[0]) && row.slice(1).every(Number.isFinite) && row[3] > 0 && row[2] >= row[3]));
}

el("stock").addEventListener("change", render);
el("period").addEventListener("change", render);
el("import").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 5000000) throw new Error("Snapshot exceeds 5 MB.");
    const content = await file.text();
    const isCsv = /\.csv$/i.test(file.name);
    const data = isCsv ? importNseCsv(content) : JSON.parse(content);
    if (!isCsv && !validSnapshot(data)) throw new Error("Choose a snapshot generated by research.py.");
    setStocks(data);
    el("status").textContent = "File loaded locally from your device.";
  } catch (error) {
    el("status").textContent = "Import failed. " + error.message;
  } finally {
    event.target.value = "";
  }
});
chart.addEventListener("pointermove", event => {
  const plotWidth = chart.clientWidth - 67;
  const index = Math.floor(event.offsetX / plotWidth * visible.length);
  const candle = visible[index];
  if (candle && event.offsetX < plotWidth) {
    const [date, open, high, low, close, volume] = candle;
    el("quote").textContent = date + " · O " + currency.format(open) + " · H " + currency.format(high) + " · L " + currency.format(low) + " · C " + currency.format(close) + " · Vol " + volume.toLocaleString("en-IN");
  }
});
new ResizeObserver(() => { if (visible.length) draw(); }).observe(chart);
el("status").textContent = "Demo mode · Synthetic prices and example signals.";
setStocks(stocks);
