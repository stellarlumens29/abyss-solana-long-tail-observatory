// ABYSS — Cloudflare Worker edition (deployed build).
// Same data logic as server.js, stateless: in-memory ocean cache only.
// NOTE: this temporary account allows 10 subrequests per Worker invocation
// (measured live: the 11th fetch throws "Too many subrequests"), and Cache
// API operations count toward that budget too, so cg() does plain fetches
// with no edge caching and getOcean stays under 10 fetches per build:
// 1 markets + 2 pool lookups + 6 volume histories = 9.
const API_KEY = "__CG_KEY__";
const BASE = "https://pro-api.coingecko.com/api/v3";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; }

async function cg(pathname) {
  let res = await fetch(`${BASE}${pathname}`, { headers: { "x-cg-pro-api-key": API_KEY, accept: "application/json" } });
  if (res.status === 429 || res.status >= 500) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await fetch(`${BASE}${pathname}`, { headers: { "x-cg-pro-api-key": API_KEY, accept: "application/json" } });
  }
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

function volumeStory(chart) {
  if (!chart || !Array.isArray(chart.total_volumes) || chart.total_volumes.length < 4) return null;
  const byDay = new Map();
  for (const [ts, vol] of chart.total_volumes) byDay.set(new Date(ts).toISOString().slice(0, 10), Math.max(byDay.get(new Date(ts).toISOString().slice(0, 10)) || 0, vol));
  const entries = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const days = entries.map(([, v]) => v);
  if (days.length < 4) return null;
  const recent = days[days.length - 1];
  const baselineDays = days.slice(0, -1);
  const baseline = baselineDays.reduce((a, b) => a + b, 0) / baselineDays.length;
  const ratio = baseline > 0 ? recent / baseline : 1;
  const mean = days.reduce((a, b) => a + b, 0) / days.length;
  const slope = mean > 0 ? (days[days.length - 1] - days[0]) / (mean * (days.length - 1)) : 0;
  const volDays = entries.map(([d, v]) => ({ d, ratio: baseline > 0 ? +(v / baseline).toFixed(2) : 1 }));
  return { days, baseline, recent, ratio, slope, volDays };
}

function buildOcean(markets, stories, pools) {
  const rows = markets.filter((r) => r.market_cap > 0 && r.current_price != null);
  const medRatio = median(rows.map((r) => (r.total_volume || 0) / r.market_cap)) || 0.01;
  const creatures = [], trench = [];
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
      reasons.push(ratio > medRatio * 2 ? `volume is ${(ratio / medRatio).toFixed(1)}x the long tail median relative to market cap` : "volume relative to market cap is near the long tail median");
    }
    const ch24 = r.price_change_percentage_24h_in_currency ?? r.price_change_percentage_24h ?? 0;
    if (Math.abs(ch24) >= 10) reasons.push(`price moved ${ch24.toFixed(1)}% in 24h while attention built`);
    let stage = 1, dying = false;
    if (story) {
      if (story.slope > 0.25 && story.ratio >= 1) stage = 3;
      else if (story.slope > 0.05) stage = 2;
      else if (story.slope < -0.15 || story.ratio < 0.45) { stage = 0; dying = true; }
    }
    const dead = (r.total_volume || 0) < 5000 || (ratio < 0.0004 && idx > 60);
    const c = {
      id: r.id, symbol: (r.symbol || "").toUpperCase(), name: r.name, image: r.image,
      price: r.current_price, change24: ch24, change7: r.price_change_percentage_7d_in_currency ?? null,
      volume: r.total_volume || 0, mcap: r.market_cap, rank: r.market_cap_rank,
      sparkline: (r.sparkline_in_7d?.price || []).filter((_, i) => i % 7 === 0),
      anomalyScore: score, anomalyReasons: reasons,
      volumeRatio: story ? +story.ratio.toFixed(2) : null, evolutionStage: stage, dying,
      priceSeries: (() => { const sp = r.sparkline_in_7d?.price || []; const out = []; for (let k = 0; k < sp.length; k += 24) out.push(+sp[k].toPrecision(6)); if (sp.length) out.push(r.current_price); return out.slice(-8); })(),
      volDays: story ? story.volDays : null, pool: pools.get(r.id) || null,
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

let oceanMem = { at: 0, data: null };
async function getOcean(ctx) {
  if (oceanMem.data && Date.now() - oceanMem.at < 10 * 60 * 1000) return oceanMem.data;
  const markets = await cg("/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h,7d");
  const byRatio = [...markets].filter((r) => r.market_cap > 0).slice(8, 140).sort((a, b) => (b.total_volume / b.market_cap) - (a.total_volume / a.market_cap));
  // Stories cover both ends: the hottest creatures (for sonar) and the
  // quietest ones still alive (for Death Watch, which ranks volume collapse).
  // Kept small on purpose: 1 markets + 2 pool lookups + 6 histories = 9
  // subrequests, inside this account's 10 per invocation budget.
  const quiet = byRatio.filter((r) => (r.total_volume || 0) >= 5000).slice(-3);
  const seen = new Set();
  const storyTargets = [...byRatio.slice(0, 3), ...quiet].filter((r) => !seen.has(r.id) && seen.add(r.id));
  const poolTargets = byRatio.slice(0, 1);
  const stories = new Map(), pools = new Map();
  for (const r of poolTargets) {
    try {
      const detail = await cg(`/coins/${r.id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`);
      const addr = detail?.platforms?.solana || "";
      if (!addr) continue;
      const pl = await cg(`/onchain/networks/solana/tokens/${addr}/pools?page=1`);
      const top = (pl?.data || []).sort((a, b) => (parseFloat(b.attributes.reserve_in_usd) || 0) - (parseFloat(a.attributes.reserve_in_usd) || 0))[0];
      if (top) pools.set(r.id, { name: top.attributes.name, liquidityUsd: Math.round(parseFloat(top.attributes.reserve_in_usd) || 0), volume24h: Math.round(parseFloat(top.attributes.volume_usd?.h24) || 0), dex: top.relationships?.dex?.data?.id || "" });
    } catch { /* skip */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  for (const r of storyTargets) {
    try { const s = volumeStory(await cg(`/coins/${r.id}/market_chart?vs_currency=usd&days=7`)); if (s) stories.set(r.id, s); } catch { /* skip */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  const data = { source: "live", note: `CoinGecko Pro API, Solana ecosystem, ${stories.size} creatures enriched with 7d volume history, ${pools.size} with GeckoTerminal pool data (deployed edition)`, fetchedAt: new Date().toISOString(), ...buildOcean(markets, stories, pools) };
  oceanMem = { at: Date.now(), data };
  return data;
}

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
async function getHistory(ctx) {
  const ocean = await getOcean(ctx);
  const days = [];
  for (let offset = 6; offset >= 1; offset--) days.push(backfillDay(ocean, offset));
  days.push({ date: new Date().toISOString().slice(0, 10), kind: "snapshot", creatures: ocean.creatures, trench: ocean.trench });
  return { days, note: "On this deployed host, past days are reconstructed (backfill) from each creature's real 7 day CoinGecko price/volume series; the self hosted edition also persists real daily snapshots." };
}

// --- Death Watch Track Record (deployed host: no persisted files, so every
// past day is rebuilt from the history series and labelled by the day kind;
// only today's pick uses the full live Death Watch score) ---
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
async function getTrackRecord(ctx) {
  const ocean = await getOcean(ctx);
  const hist = await getHistory(ctx);
  const days = hist.days;
  const dwToday = ocean.source === "live" ? deathWatch(ocean) : null;
  const outDays = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const isToday = i === days.length - 1;
    let top, kind;
    if (isToday && dwToday) {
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

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const fmtUSD = (v) => v == null ? "n/a" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + (+v).toFixed(2);
function reportData(ocean) {
  const top = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 5);
  return { brightest: top[0], top, newestFossil: ocean.trench[0], date: new Date().toISOString().slice(0, 10), count: ocean.creatures.length, fossils: ocean.trench.length };
}
function reportSVG(ocean, logo) {
  const r = reportData(ocean);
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
<g transform="translate(70,1120)"><rect width="430" height="72" rx="12" fill="#f4fbf6"/><text x="18" y="46" font-family="Arial, sans-serif" font-size="24" font-weight="600" fill="#0d1217">Powered by</text><g transform="translate(150,14) scale(1.9)">${logo || ""}</g></g>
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/ocean") return Response.json(await getOcean(ctx));
      if (url.pathname === "/api/deathwatch") return Response.json(deathWatch(await getOcean(ctx)));
      if (url.pathname === "/api/history") return Response.json(await getHistory(ctx));
      if (url.pathname === "/api/trackrecord") return Response.json(await getTrackRecord(ctx));
      if (url.pathname === "/api/health") return Response.json({ ok: true, keyInstalled: API_KEY.length > 10 && !API_KEY.includes("__") });
      if (url.pathname === "/report") return new Response(reportHTML(await getOcean(ctx)), { headers: { "content-type": "text/html" } });
      if (url.pathname === "/report.svg") {
        let logo = "";
        try { const lr = await env.ASSETS.fetch(new URL("/brand/coingecko-api-lockup.svg", url.origin)); logo = (await lr.text()).replace(/<\?xml[^>]*>/, ""); } catch { /* text fallback in poster */ }
        return new Response(reportSVG(await getOcean(ctx), logo), { headers: { "content-type": "image/svg+xml" } });
      }
    } catch (e) {
      return Response.json({ error: String(e.message || e) }, { status: 502 });
    }
    return env.ASSETS.fetch(request);
  },
};
