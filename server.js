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
  const entries = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const days = entries.map(([, v]) => v);
  if (days.length < 4) return null;
  const recent = days[days.length - 1];
  const baselineDays = days.slice(0, -1);
  const baseline = baselineDays.reduce((a, b) => a + b, 0) / baselineDays.length;
  const ratio = baseline > 0 ? recent / baseline : 1;
  // simple slope over the week, normalised by the mean
  const mean = days.reduce((a, b) => a + b, 0) / days.length;
  const slope = mean > 0 ? (days[days.length - 1] - days[0]) / (mean * (days.length - 1)) : 0;
  // dated per-day volumes, each expressed against the same baseline (for the Fossil Time Machine)
  const volDays = entries.map(([d, v]) => ({ d, ratio: baseline > 0 ? +(v / baseline).toFixed(2) : 1 }));
  return { days, baseline, recent, ratio, slope, volDays };
}

function buildOcean(markets, stories, pools = new Map()) {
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
      if (story.ratio >= 1.5) reasons.push(`24h volume is ${story.ratio.toFixed(1)}x its own 7 day baseline`);
      else if (story.ratio <= 0.6) reasons.push(`volume faded to ${story.ratio.toFixed(1)}x its 7 day baseline`);
      else reasons.push("volume is close to its own 7 day baseline");
    } else {
      const z = Math.log2(Math.max(ratio, 1e-6) / Math.max(medRatio, 1e-6));
      score = clamp(Math.round(50 + 22 * z), 0, 100);
      if (ratio > medRatio * 2) reasons.push(`volume is ${(ratio / medRatio).toFixed(1)}x the long tail median relative to market cap`);
      else reasons.push("volume relative to market cap is near the long tail median");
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
      // daily closes sampled from the 7d hourly sparkline (oldest -> today), for the Fossil Time Machine
      priceSeries: (() => { const sp = r.sparkline_in_7d?.price || []; const out = []; for (let k = 0; k < sp.length; k += 24) out.push(+sp[k].toPrecision(6)); if (sp.length) out.push(r.current_price); return out.slice(-8); })(),
      volDays: story ? story.volDays : null,
      pool: pools.get(r.id) || null,
    };
    if (dead && creatures.length > 40) trench.push({ ...c, fossil: true });
    else if (idx >= 8 && creatures.length < 120) creatures.push(c);
  });
  return { creatures, trench: trench.slice(0, 24) };
}

// --- Death Watch: which creature is closest to dying? ---
// Score 0 to 100 from live numbers only. A creature "dies" when its volume
// collapses vs its own baseline and it sinks to the Trench as a fossil.
// Every ranked creature carries a plain language reason built from its real numbers.
function deathWord(score) {
  return score >= 80 ? "critical" : score >= 60 ? "high" : score >= 40 ? "watch" : "low";
}
function deathWatch(ocean) {
  const creatures = ocean.creatures || [];
  const ratios = creatures.map((c) => (c.volume || 0) / Math.max(c.mcap, 1)).filter((r) => r > 0);
  const medRatio = median(ratios) || 0.01;
  const rows = creatures.map((c) => {
    let score = 0;
    let daysFading = null;
    let signal = "partial";
    const bits = [];
    const ch7 = c.change7 ?? null;
    const ch24 = c.change24 ?? null;
    const liq = c.pool?.liquidityUsd ?? null;
    if (c.volDays && c.volDays.length >= 4) {
      // full signal: own 7 day volume history was sampled for this creature
      signal = "full";
      const ratio = c.volumeRatio ?? 1;
      // volume collapse vs own baseline: ratio 1 -> 5, 0.5 -> 25, 0.25 -> 40, 0.1 -> 60, 0.05 -> 75, 0.02 -> 95
      score += ratio >= 1 ? 5 : clamp(Math.round(10 + 15 * Math.log2(1 / Math.max(ratio, 0.02))), 0, 95);
      let n = 0;
      for (let i = c.volDays.length - 1; i >= 0; i--) {
        if (c.volDays[i].ratio < 0.6) n++; else break;
      }
      daysFading = n;
      score += Math.min(n, 4) * 5;
      if (ratio >= 1) bits.push(`Volume is running at ${ratio.toFixed(1)}x its own 7 day average, so the light is still on`);
      else bits.push(ratio < 0.01 ? `Volume is now less than 0.01x its own 7 day average` : `Volume is now only ${ratio.toFixed(2)}x its own 7 day average`);
      if (daysFading >= 2) bits.push(`It has faded for ${daysFading} days in a row`);
      if (ch7 != null && ch7 <= -10) bits.push(`Price fell ${Math.abs(ch7).toFixed(0)}% this week`);
      else if (ch24 != null && ch24 <= -8) bits.push(`Price fell ${Math.abs(ch24).toFixed(0)}% in the last 24 hours`);
      if (liq != null && liq < 10000) bits.push(`Its top pool holds only ${fmtUSD(liq)} of liquidity`);
      if (c.dying) bits.push(`It is already flickering toward the trench`);
    } else {
      // partial signal: no 7 day history sampled, judge from today's snapshot only
      const rel = ((c.volume || 0) / Math.max(c.mcap, 1)) / medRatio;
      score += rel < 0.25 ? 40 : rel < 0.5 ? 25 : rel < 1 ? 10 : 5;
      bits.push(rel < 0.1 ? `Volume today is less than 0.1x the long tail median for its size` : `Volume today is only ${rel.toFixed(1)}x the long tail median for its size`);
      if (ch7 != null && ch7 <= -10) bits.push(`Price fell ${Math.abs(ch7).toFixed(0)}% this week`);
      bits.push(`No 7 day history was sampled for this one yet, so treat this as an early warning, not a verdict`);
    }
    if (ch7 != null) {
      if (ch7 <= -30) score += 10; else if (ch7 <= -20) score += 7; else if (ch7 <= -10) score += 4;
    }
    if (ch24 != null) {
      if (ch24 <= -15) score += 5; else if (ch24 <= -8) score += 3;
    }
    if (liq != null) { if (liq < 1000) score += 8; else if (liq < 10000) score += 5; }
    if (c.dying) score += 5;
    score = clamp(score, 0, 100);
    return {
      id: c.id, symbol: c.symbol, name: c.name, price: c.price, rank: c.rank,
      volume: c.volume, mcap: c.mcap, change24: ch24, change7: ch7,
      volumeRatio: c.volumeRatio ?? null, daysFading, poolLiquidityUsd: liq,
      signal, deathScore: score, deathWord: deathWord(score), reason: bits.join(". ") + ".",
    };
  });
  rows.sort((a, b) => b.deathScore - a.deathScore);
  const full = rows.filter((r) => r.signal === "full").length;
  return {
    source: ocean.source, fetchedAt: ocean.fetchedAt || new Date().toISOString(),
    count: creatures.length, fossilsAlready: (ocean.trench || []).length,
    coverage: { full, partial: rows.length - full },
    top: rows.slice(0, 10),
    note: ocean.source === "live"
      ? `Death risk from live CoinGecko data. ${full} of ${rows.length} creatures have a full 7 day volume history; the rest are an early warning from today's snapshot only.`
      : "SAMPLE DATA, live API unreachable when this was generated",
  };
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
      anomalyReasons: ["SAMPLE DATA, live API unreachable when this was generated"],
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
      // enrich the most promising candidates with their own 7-day volume history:
      // the hottest by volume ratio (for sonar) and the quietest still alive
      // ones (for Death Watch, which ranks volume collapse)
      const ranked = [...markets].filter((r) => r.market_cap > 0).slice(8, 140)
        .sort((a, b) => (b.total_volume / b.market_cap) - (a.total_volume / a.market_cap));
      const quiet = ranked.filter((r) => (r.total_volume || 0) >= 5000).slice(-8);
      const seenIds = new Set();
      const storyTargets = [...ranked.slice(0, 36), ...quiet].filter((r) => !seenIds.has(r.id) && seenIds.add(r.id));
      const byRatio = ranked.slice(0, 36);
      const stories = new Map();
      for (const r of storyTargets) {
        try {
          const chart = await cg(`/coins/${r.id}/market_chart?vs_currency=usd&days=7`, 12 * 3600 * 1000, `hist_${r.id}.json`);
          const story = volumeStory(chart);
          if (story) stories.set(r.id, story);
        } catch { /* keep provisional score */ }
        await sleep(120);
      }
      // GeckoTerminal on-chain pools for the same enriched candidates (cached hard; addresses barely change)
      const pools = new Map();
      for (const r of byRatio) {
        try {
          const cached = cacheRead(`pool_${r.id}.json`, 12 * 3600 * 1000);
          if (cached) { if (cached.pool) pools.set(r.id, cached.pool); continue; }
          const detail = await cg(`/coins/${r.id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, 7 * 24 * 3600 * 1000, `coin_${r.id}.json`);
          const addr = detail?.platforms?.solana || detail?.detail_platforms?.solana?.contract_address || "";
          let pool = null;
          if (addr) {
            const pl = await cg(`/onchain/networks/solana/tokens/${addr}/pools?page=1`, 12 * 3600 * 1000, `poolsraw_${r.id}.json`);
            const top = (pl?.data || []).sort((a, b) => (parseFloat(b.attributes.reserve_in_usd) || 0) - (parseFloat(a.attributes.reserve_in_usd) || 0))[0];
            if (top) pool = { name: top.attributes.name, liquidityUsd: Math.round(parseFloat(top.attributes.reserve_in_usd) || 0), volume24h: Math.round(parseFloat(top.attributes.volume_usd?.h24) || 0), dex: top.relationships?.dex?.data?.id || "" };
          }
          cacheWrite(`pool_${r.id}.json`, { pool });
          if (pool) pools.set(r.id, pool);
        } catch { /* no pool data for this creature */ }
        await sleep(120);
      }
      data = { source: "live", note: `CoinGecko Pro API, Solana ecosystem, ${stories.size} creatures enriched with 7d volume history, ${pools.size} with GeckoTerminal pool data`, fetchedAt: new Date().toISOString(), ...buildOcean(markets, stories, pools) };
      saveSnapshot(data);
      saveDeathWatch(data);
    } catch (e) {
      data = { source: "sample", note: `Live API failed (${e.message}), sample data shown`, fetchedAt: new Date().toISOString(), ...sampleOcean() };
    }
  }
  oceanCache = { at: Date.now(), data };
  return data;
}

// --- Fossil Time Machine: daily snapshots on disk ---
const SNAP_DIR = path.join(ROOT, "data", "snapshots");
function saveSnapshot(data) {
  try {
    if (data.source !== "live") return;
    fs.mkdirSync(SNAP_DIR, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    const p = path.join(SNAP_DIR, `${day}.json`);
    if (fs.existsSync(p)) return; // one snapshot per day
    const slim = (c) => ({ id: c.id, symbol: c.symbol, name: c.name, price: c.price, change24: c.change24, volume: c.volume, mcap: c.mcap, rank: c.rank, anomalyScore: c.anomalyScore, volumeRatio: c.volumeRatio, evolutionStage: c.evolutionStage, dying: c.dying, fossil: !!c.fossil });
    fs.writeFileSync(p, JSON.stringify({ date: day, kind: "snapshot", creatures: data.creatures.map(slim), trench: data.trench.map(slim) }));
  } catch { /* snapshots are best-effort */ }
}
// --- Death Watch Track Record: persist each day's real top 10, judge later ---
const DW_DIR = path.join(ROOT, "data", "deathwatch");
function saveDeathWatch(data) {
  try {
    if (data.source !== "live") return;
    fs.mkdirSync(DW_DIR, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    const p = path.join(DW_DIR, `${day}.json`);
    if (fs.existsSync(p)) return; // one record per day
    const dw = deathWatch(data);
    fs.writeFileSync(p, JSON.stringify({ date: day, kind: "snapshot", top: dw.top.map((r) => ({ id: r.id, symbol: r.symbol, name: r.name, deathScore: r.deathScore, deathWord: r.deathWord, signal: r.signal })) }));
  } catch { /* best effort */ }
}
// Reduced death score for a past day, from that day's saved snapshot fields
// only. The snapshots store no volDays, no 7d change and no pool liquidity,
// so those components are honestly absent here; the pick is labelled by the
// day kind (snapshot or backfill), never presented as the full live score.
function deathScoreFromDay(c, medRatio) {
  let score = 0;
  if (c.volumeRatio != null) {
    const ratio = c.volumeRatio;
    score += ratio >= 1 ? 5 : clamp(Math.round(10 + 15 * Math.log2(1 / Math.max(ratio, 0.02))), 0, 95);
  } else {
    const rel = ((c.volume || 0) / Math.max(c.mcap, 1)) / medRatio;
    score += rel < 0.25 ? 40 : rel < 0.5 ? 25 : rel < 1 ? 10 : 5;
  }
  if (c.change24 != null) { if (c.change24 <= -15) score += 5; else if (c.change24 <= -8) score += 3; }
  if (c.dying) score += 5;
  return clamp(score, 0, 100);
}
// Judge one pick from later days only. Returns the verdict plus which later
// day and kind the call rests on, so the panel can show its evidence.
function judgeOutcome(pickId, pickDate, laterDays) {
  const pickMs = new Date(pickDate + "T00:00:00Z").getTime();
  for (let i = laterDays.length - 1; i >= 0; i--) {
    const d = laterDays[i];
    const all = [...(d.creatures || []), ...(d.trench || [])];
    const c = all.find((x) => x.id === pickId);
    if (!c) continue;
    const daysAfter = Math.round((new Date(d.date + "T00:00:00Z").getTime() - pickMs) / 864e5);
    if (daysAfter < 2) return { verdict: "watching", date: d.date, kind: d.kind, why: "too soon to call" };
    if (c.fossil || (c.volume != null && c.volume < 5000)) return { verdict: "died", date: d.date, kind: d.kind, why: c.fossil ? "sunk to the trench as a fossil" : "24h volume fell under $5,000" };
    if (c.volumeRatio != null && c.volumeRatio >= 1) return { verdict: "survived", date: d.date, kind: d.kind, why: "volume recovered to its own baseline" };
    return { verdict: "watching", date: d.date, kind: d.kind, why: "neither dead nor recovered yet" };
  }
  return { verdict: "watching", date: null, kind: null, why: "no later data" };
}
async function getTrackRecord() {
  const ocean = await getOcean();
  const hist = await getHistory();
  const days = hist.days;
  const dwToday = ocean.source === "live" ? deathWatch(ocean) : null;
  let persisted = {};
  try {
    for (const f of fs.readdirSync(DW_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))) {
      persisted[f.slice(0, 10)] = JSON.parse(fs.readFileSync(path.join(DW_DIR, f), "utf8"));
    }
  } catch { /* no persisted picks yet */ }
  const outDays = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const isToday = i === days.length - 1;
    let top, kind;
    if (persisted[d.date]) { top = persisted[d.date].top; kind = "snapshot"; }
    else if (isToday && dwToday) {
      top = dwToday.top.map((r) => ({ id: r.id, symbol: r.symbol, name: r.name, deathScore: r.deathScore, deathWord: r.deathWord, signal: r.signal }));
      kind = "snapshot";
    } else {
      const alive = (d.creatures || []).filter((c) => !c.fossil);
      const ratios = alive.map((c) => (c.volume || 0) / Math.max(c.mcap, 1)).filter((r) => r > 0);
      const med = median(ratios) || 0.01;
      top = alive.map((c) => {
        const s = deathScoreFromDay(c, med);
        return { id: c.id, symbol: c.symbol, name: c.name, deathScore: s, deathWord: deathWord(s), signal: "reconstructed" };
      }).sort((a, b) => b.deathScore - a.deathScore).slice(0, 10);
      kind = d.kind;
    }
    const later = days.slice(i + 1);
    outDays.push({
      date: d.date, kind,
      picks: top.map((p) => ({ ...p, pickKind: kind, outcome: judgeOutcome(p.id, d.date, later) })),
    });
  }
  let wins = 0, losses = 0, watching = 0;
  for (const day of outDays) for (const p of day.picks) {
    if (p.outcome.verdict === "died") wins++;
    else if (p.outcome.verdict === "survived") losses++;
    else watching++;
  }
  const called = wins + losses;
  return {
    days: outDays,
    wins, losses, watching, called,
    accuracy: called ? +(wins / called).toFixed(2) : null,
    note: "Each day's top 10 is the real Death Watch list where it was saved; past days without a saved list are rebuilt from that day's saved snapshot numbers and labelled by the day kind. Outcomes are judged from later days only: died means the creature sank to the trench as a fossil or its 24h volume fell under $5,000, survived means its volume recovered to its own baseline, and a pick needs a later day at least 2 days out before it can be called. Uncalled picks never count as wins.",
  };
}
function listSnapshots() {
  try {
    return fs.readdirSync(SNAP_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).sort();
  } catch { return []; }
}
function readSnapshot(day) {
  try { return JSON.parse(fs.readFileSync(path.join(SNAP_DIR, `${day}.json`), "utf8")); } catch { return null; }
}
// Backfilled past days, derived honestly from each creature's real 7d series.
// Returns per-creature state for the day that is `offset` days before today (1..6).
function backfillDay(ocean, offset) {
  const date = new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
  const mapState = (c) => {
    const ps = c.priceSeries || [];
    const price = ps.length > offset ? ps[ps.length - 1 - offset] : c.price;
    let score = c.anomalyScore, ratio = c.volumeRatio, stage = c.evolutionStage;
    if (c.volDays && c.volDays.length > offset) {
      ratio = c.volDays[c.volDays.length - 1 - offset].ratio;
      score = clamp(Math.round(50 * Math.log2(Math.max(ratio, 0.05)) + 50), 0, 100);
      stage = ratio >= 1.5 ? Math.max(stage, 2) : ratio < 0.45 ? 0 : Math.min(stage, 1);
    }
    return { id: c.id, symbol: c.symbol, name: c.name, price, change24: c.change24, volume: c.volume, mcap: c.mcap, rank: c.rank, anomalyScore: score, volumeRatio: ratio, evolutionStage: stage, dying: ratio != null && ratio < 0.45, fossil: !!c.fossil };
  };
  return { date, kind: "backfill", creatures: ocean.creatures.map(mapState), trench: ocean.trench.map(mapState) };
}
async function getHistory() {
  const ocean = await getOcean();
  const days = [];
  const snaps = new Set(listSnapshots());
  for (let offset = 6; offset >= 1; offset--) {
    const date = new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
    if (snaps.has(date)) { const s = readSnapshot(date); if (s) { days.push(s); continue; } }
    if (ocean.source === "live") days.push(backfillDay(ocean, offset));
  }
  days.push({ date: new Date().toISOString().slice(0, 10), kind: ocean.source === "live" ? "snapshot" : "sample", creatures: ocean.creatures, trench: ocean.trench });
  return { days, note: "Days marked snapshot are real persisted daily snapshots; days marked backfill are reconstructed from each creature's real 7 day CoinGecko price/volume series." };
}

// --- Daily Deep-Dive report (HTML poster + SVG poster, attribution on the poster itself) ---
function reportData(ocean) {
  const brightest = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore)[0];
  const top = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 5);
  const newestFossil = ocean.trench[0];
  const date = new Date().toISOString().slice(0, 10);
  return { brightest, top, newestFossil, date, count: ocean.creatures.length, fossils: ocean.trench.length };
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const fmtUSD = (v) => v == null ? "n/a" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + (+v).toFixed(2);
function reportSVG(ocean) {
  const r = reportData(ocean);
  let logo = "";
  try { logo = fs.readFileSync(path.join(ROOT, "public", "brand", "coingecko-api-lockup.svg"), "utf8").replace(/<\?xml[^>]*>/, ""); } catch { /* text fallback below */ }
  const rows = r.top.map((c, i) => `<text x="70" y="${452 + i * 44}" font-size="24" fill="${i === 0 ? "#00e887" : "#dff7ec"}">${i + 1}. ${esc(c.symbol)}, anomaly ${c.anomalyScore} · ${fmtUSD(c.volume)} vol</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d4a6e"/><stop offset=".55" stop-color="#04263e"/><stop offset="1" stop-color="#01040a"/></linearGradient></defs>
<rect width="1080" height="1350" fill="url(#bg)"/>
${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 173) % 1080}" cy="${(i * 311) % 1250}" r="${1 + (i % 3)}" fill="#bfeee0" opacity=".5"/>`).join("")}
<text x="70" y="120" font-family="Arial, sans-serif" font-size="72" font-weight="800" letter-spacing="14" fill="#eafff5">ABYSS</text>
<text x="70" y="168" font-family="Arial, sans-serif" font-size="26" letter-spacing="4" fill="#8fb8a8">DAILY DEEP DIVE · ${r.date}</text>
<text x="70" y="262" font-family="Arial, sans-serif" font-size="30" fill="#8fb8a8">BRIGHTEST CREATURE IN THE DARK</text>
<text x="70" y="330" font-family="Arial, sans-serif" font-size="64" font-weight="800" fill="#00e887">${esc(r.brightest?.symbol || "n/a")}</text>
<text x="70" y="378" font-family="Arial, sans-serif" font-size="26" fill="#dff7ec">${esc(r.brightest?.name || "")} · anomaly ${r.brightest?.anomalyScore ?? "n/a"} · price ${fmtUSD(r.brightest?.price)}</text>
<text x="70" y="416" font-family="Arial, sans-serif" font-size="22" fill="#8fb8a8">${esc((r.brightest?.anomalyReasons || [""])[0])}</text>
${rows}
<text x="70" y="716" font-family="Arial, sans-serif" font-size="30" fill="#8fb8a8">NEWEST FOSSIL IN THE TRENCH</text>
<text x="70" y="772" font-family="Arial, sans-serif" font-size="44" font-weight="800" fill="#9fb4ba">${esc(r.newestFossil?.symbol || "n/a")}</text>
<text x="70" y="816" font-family="Arial, sans-serif" font-size="24" fill="#dff7ec">${esc(r.newestFossil?.name || "")} · 24h volume ${fmtUSD(r.newestFossil?.volume)}, gone quiet, sunk, fossilised</text>
<text x="70" y="900" font-family="Arial, sans-serif" font-size="24" fill="#8fb8a8">${r.count} creatures observed · ${r.fossils} fossils in the trench</text>
<g transform="translate(70,1120)"><rect width="430" height="72" rx="12" fill="#f4fbf6"/><text x="18" y="46" font-family="Arial, sans-serif" font-size="24" font-weight="600" fill="#0d1217">Powered by</text><g transform="translate(150,14) scale(1.9)">${logo}</g></g>
<text x="70" y="1240" font-family="Arial, sans-serif" font-size="19" fill="#8fb8a8">Price data by CoinGecko · On chain data provided by GeckoTerminal</text>
<text x="70" y="1272" font-family="Arial, sans-serif" font-size="17" fill="#5f8577">ABYSS is an independent hackathon project, not endorsed or sponsored by CoinGecko</text>
</svg>`;
}
function reportHTML(ocean) {
  const r = reportData(ocean);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>ABYSS Daily Deep Dive · ${r.date}</title>
<style>body{margin:0;background:#010a18;color:#dff7ec;font-family:"Avenir Next","Segoe UI",system-ui,sans-serif;display:flex;justify-content:center;padding:28px}
.poster{width:min(680px,94vw);background:linear-gradient(180deg,#0d4a6e,#04263e 55%,#01040a);border:1px solid rgba(0,232,135,.25);border-radius:22px;padding:38px 42px}
h1{letter-spacing:.35em;margin:0;font-size:40px}.sub{color:#8fb8a8;letter-spacing:.2em;font-size:13px;margin-top:6px}
h3{color:#8fb8a8;letter-spacing:.14em;font-size:14px;margin:30px 0 6px}.big{font-size:44px;font-weight:800;color:#00e887}
.fossil{font-size:30px;font-weight:800;color:#9fb4ba}.row{padding:6px 0;border-bottom:1px solid rgba(0,232,135,.12)}
.attr{margin-top:30px;background:#f4fbf6;border-radius:10px;padding:8px 14px;display:inline-flex;gap:9px;align-items:center;color:#0d1217;font-weight:600;font-size:14px}
.fine{color:#5f8577;font-size:12.5px;margin-top:12px;line-height:1.6}a{color:#00e887}</style></head><body>
<div class="poster"><h1>ABYSS</h1><div class="sub">DAILY DEEP DIVE · ${r.date} · SOLANA LONG TAIL OBSERVATORY</div>
<h3>BRIGHTEST CREATURE IN THE DARK</h3><div class="big">${esc(r.brightest?.symbol)}</div>
<div>${esc(r.brightest?.name)} · anomaly ${r.brightest?.anomalyScore} · price ${fmtUSD(r.brightest?.price)} · ${esc((r.brightest?.anomalyReasons || [""])[0])}</div>
<h3>REX'S SONAR BOARD</h3>${r.top.map((c, i) => `<div class="row">${i + 1}. <b>${esc(c.symbol)}</b>, anomaly ${c.anomalyScore} · ${fmtUSD(c.volume)} volume</div>`).join("")}
<h3>NEWEST FOSSIL IN THE TRENCH</h3><div class="fossil">${esc(r.newestFossil?.symbol)}</div>
<div>${esc(r.newestFossil?.name)} · 24h volume ${fmtUSD(r.newestFossil?.volume)}, gone quiet, sunk, fossilised</div>
<div style="margin-top:22px;color:#8fb8a8">${r.count} creatures observed · ${r.fossils} fossils in the trench</div>
<div class="attr"><span>Powered by</span><img src="/brand/coingecko-api-lockup.svg" alt="CoinGecko API" height="22"></div>
<div class="fine">Price data by CoinGecko · On chain data provided by GeckoTerminal<br>ABYSS is an independent hackathon project and is not endorsed or sponsored by CoinGecko<br><a href="/report.svg">Download this poster as SVG</a> · <a href="/">Back to the ocean</a></div>
</div></body></html>`;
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
  if (url.pathname === "/api/deathwatch") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(deathWatch(await getOcean())));
    return;
  }
  if (url.pathname === "/api/history") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(await getHistory()));
    return;
  }
  if (url.pathname === "/api/trackrecord") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(await getTrackRecord()));
    return;
  }
  if (url.pathname === "/report") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(reportHTML(await getOcean()));
    return;
  }
  if (url.pathname === "/report.svg") {
    res.writeHead(200, { "content-type": "image/svg+xml" });
    res.end(reportSVG(await getOcean()));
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
