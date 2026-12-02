// ABYSS — Solana Long Tail Observatory
// Tiny zero-dependency server. All CoinGecko calls happen here, server-side,
// so the Analyst API key in .env never reaches the browser.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(ROOT, ".cache");
fs.mkdirSync(CACHE_DIR, { recursive: true });

// --- env ---
const env = {};
try {
  for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
} catch { /* no .env -> sample mode */ }
const API_KEY = env.COINGECKO_API_KEY || process.env.COINGECKO_API_KEY || "";
const BASE = "https://pro-api.coingecko.com/api/v3";
const PORT = process.env.PORT || 4173;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cacheRead(name, ttlMs) {
  try {
    const p = path.join(CACHE_DIR, name);
    const st = fs.statSync(p);
    if (Date.now() - st.mtimeMs < ttlMs) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch { /* miss */ }
  return null;
}
function cacheWrite(name, data) {
  try { fs.writeFileSync(path.join(CACHE_DIR, name), JSON.stringify(data)); } catch { /* ignore */ }
}

async function cg(pathname, ttlMs, cacheName) {
  const hit = cacheRead(cacheName, ttlMs);
  if (hit) return hit;
  const res = await fetch(`${BASE}${pathname}`, {
    headers: { "x-cg-pro-api-key": API_KEY, accept: "application/json" },
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${pathname.split("?")[0]}`);
  const data = await res.json();
  cacheWrite(cacheName, data);
  return data;
}

// --- scoring helpers ---
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; }

// Aggregate market_chart total_volumes into per-day buckets and judge the trend.
function volumeStory(chart) {
  if (!chart || !Array.isArray(chart.total_volumes) || chart.total_volumes.length < 4) return null;
  const byDay = new Map();
  for (const [ts, vol] of chart.total_volumes) {
    const day = new Date(ts).toISOString().slice(0, 10);
    byDay.set(day, Math.max(byDay.get(day) || 0, vol)); // daily snapshot value
  }
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v);
  if (days.length < 4) return null;
  const recent = days[days.length - 1];
  const baselineDays = days.slice(0, -1);
  const baseline = baselineDays.reduce((a, b) => a + b, 0) / baselineDays.length;
  const ratio = baseline > 0 ? recent / baseline : 1;
  // simple slope over the week, normalised by the mean
  const mean = days.reduce((a, b) => a + b, 0) / days.length;
  const slope = mean > 0 ? (days[days.length - 1] - days[0]) / (mean * (days.length - 1)) : 0;
  return { days, baseline, recent, ratio, slope };
}

function buildOcean(markets, stories) {
  const rows = markets.filter((r) => r.market_cap > 0 && r.current_price != null);
  const ratios = rows.map((r) => (r.total_volume || 0) / r.market_cap);
  const medRatio = median(ratios) || 0.01;

  const creatures = [];
  const trench = [];
  // rows are market-cap desc: the first 8 are the "surface" everyone already sees.
  rows.forEach((r, idx) => {
    const ratio = (r.total_volume || 0) / r.market_cap;
    const story = stories.get(r.id) || null;
    const reasons = [];
    let score;
    if (story) {
      score = clamp(Math.round(50 * Math.log2(Math.max(story.ratio, 0.05)) + 50), 0, 100);
      if (story.ratio >= 1.5) reasons.push(`24h volume is ${story.ratio.toFixed(1)}x its own 7-day baseline`);
      else if (story.ratio <= 0.6) reasons.push(`volume faded to ${story.ratio.toFixed(1)}x its 7-day baseline`);
      else reasons.push("volume is close to its own 7-day baseline");
    } else {
      const z = Math.log2(Math.max(ratio, 1e-6) / Math.max(medRatio, 1e-6));
      score = clamp(Math.round(50 + 22 * z), 0, 100);
      if (ratio > medRatio * 2) reasons.push(`volume is ${(ratio / medRatio).toFixed(1)}x the long-tail median relative to market cap`);
      else reasons.push("volume relative to market cap is near the long-tail median");
    }
    const ch24 = r.price_change_percentage_24h_in_currency ?? r.price_change_percentage_24h ?? 0;
    if (Math.abs(ch24) >= 10) reasons.push(`price moved ${ch24.toFixed(1)}% in 24h while attention built`);
    // evolution from the multi-day volume story
    let stage = 1, dying = false;
    if (story) {
      if (story.slope > 0.25 && story.ratio >= 1) stage = 3;
      else if (story.slope > 0.05) stage = 2;
      else if (story.slope < -0.15 || story.ratio < 0.45) { stage = 0; dying = true; }
    }
    const dead = (r.total_volume || 0) < 5000 || (ratio < 0.0004 && idx > 60);
    const c = {
      id: r.id, symbol: (r.symbol || "").toUpperCase(), name: r.name, image: r.image,
      price: r.current_price, change24: ch24,
      change7: r.price_change_percentage_7d_in_currency ?? null,
      volume: r.total_volume || 0, mcap: r.market_cap, rank: r.market_cap_rank,
      sparkline: (r.sparkline_in_7d?.price || []).filter((_, i) => i % 7 === 0),
      anomalyScore: score, anomalyReasons: reasons,
      volumeRatio: story ? +story.ratio.toFixed(2) : null,
      evolutionStage: stage, dying,
    };
    if (dead && creatures.length > 40) trench.push({ ...c, fossil: true });
    else if (idx >= 8 && creatures.length < 120) creatures.push(c);
  });
  return { creatures, trench: trench.slice(0, 24) };
}

// --- clearly-labeled sample fallback (used only if the live API is unreachable) ---
function sampleOcean() {
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const creatures = [], trench = [];
  for (let i = 0; i < 110; i++) {
    const ch = (rnd() - 0.45) * 30;
    const c = {
      id: `sample-${i}`, symbol: `SMP${i}`, name: `Sample Creature ${i}`, image: null,
      price: +(rnd() * 2).toFixed(4), change24: +ch.toFixed(1), change7: +((rnd() - 0.5) * 60).toFixed(1),
      volume: Math.round(rnd() * 900000), mcap: Math.round(500000 + (110 - i) * 900000),
      rank: 40 + i, sparkline: Array.from({ length: 24 }, () => rnd()),
      anomalyScore: Math.round(rnd() * 100),
      anomalyReasons: ["SAMPLE DATA — live API unreachable when this was generated"],
      volumeRatio: +(0.4 + rnd() * 2.4).toFixed(2),
      evolutionStage: Math.floor(rnd() * 4), dying: rnd() < 0.12,
    };
    if (i > 92) trench.push({ ...c, fossil: true }); else creatures.push(c);
  }
  return { creatures, trench };
}

let oceanCache = { at: 0, data: null };
async function getOcean() {
  if (oceanCache.data && Date.now() - oceanCache.at < 10 * 60 * 1000) return oceanCache.data;
  let data;
  if (!API_KEY) {
    data = { source: "sample", note: "No API key installed", fetchedAt: new Date().toISOString(), ...sampleOcean() };
  } else {
    try {
      const markets = await cg(
        "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h,7d",
        10 * 60 * 1000, "markets.json");
      // enrich the most promising candidates with their own 7-day volume history
      const byRatio = [...markets].filter((r) => r.market_cap > 0).slice(8, 140)
        .sort((a, b) => (b.total_volume / b.market_cap) - (a.total_volume / a.market_cap)).slice(0, 36);
      const stories = new Map();
      for (const r of byRatio) {
        try {
          const chart = await cg(`/coins/${r.id}/market_chart?vs_currency=usd&days=7`, 12 * 3600 * 1000, `hist_${r.id}.json`);
          const story = volumeStory(chart);
          if (story) stories.set(r.id, story);
        } catch { /* keep provisional score */ }
        await sleep(120);
      }
      data = { source: "live", note: `CoinGecko Pro API, Solana ecosystem, ${stories.size} creatures enriched with 7d volume history`, fetchedAt: new Date().toISOString(), ...buildOcean(markets, stories) };
    } catch (e) {
      data = { source: "sample", note: `Live API failed (${e.message}) — sample data shown`, fetchedAt: new Date().toISOString(), ...sampleOcean() };
    }
  }
  oceanCache = { at: Date.now(), data };
  return data;
}

// --- http ---
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/ocean") {
    const data = await getOcean();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
    return;
  }
  if (url.pathname === "/api/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, keyInstalled: Boolean(API_KEY) }));
    return;
  }
  const file = url.pathname === "/" ? "/index.html" : url.pathname;
  const fp = path.join(ROOT, "public", file);
  if (!fp.startsWith(path.join(ROOT, "public")) || !fs.existsSync(fp)) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(fp)] || "application/octet-stream" });
  fs.createReadStream(fp).pipe(res);
});
server.listen(PORT, () => console.log(`ABYSS listening on http://localhost:${PORT}`));
