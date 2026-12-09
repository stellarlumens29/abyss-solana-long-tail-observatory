// Debug: (1) which creature differs between node death scores and page death scores
// (2) what covers the data panel close button at its click point.
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = "http://localhost:4173";
const CHROME = "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; };

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const medRatio = median(ocean.creatures.map((c) => (c.volume || 0) / Math.max(c.mcap, 1)));
function deathScore(c) {
  let s = 0; const ch7 = c.change7 ?? null, ch24 = c.change24 ?? null, liq = c.pool?.liquidityUsd ?? null;
  if (c.volDays && c.volDays.length >= 4) {
    const r = c.volumeRatio ?? 1;
    s += r >= 1 ? 5 : clamp(Math.round(10 + 15 * Math.log2(1 / Math.max(r, 0.02))), 0, 95);
    let n = 0; for (let i = c.volDays.length - 1; i >= 0; i--) { if (c.volDays[i].ratio < 0.6) n++; else break; }
    s += Math.min(n, 4) * 5;
  } else {
    const rel = ((c.volume || 0) / Math.max(c.mcap, 1)) / medRatio;
    s += rel < 0.25 ? 40 : rel < 0.5 ? 25 : rel < 1 ? 10 : 5;
  }
  if (ch7 != null) { if (ch7 <= -30) s += 10; else if (ch7 <= -20) s += 7; else if (ch7 <= -10) s += 4; }
  if (ch24 != null) { if (ch24 <= -15) s += 5; else if (ch24 <= -8) s += 3; }
  if (liq != null) { if (liq < 1000) s += 8; else if (liq < 10000) s += 5; }
  if (c.dying) s += 5;
  return clamp(s, 0, 100);
}
const nodeScores = new Map(ocean.creatures.map((c) => [c.id, deathScore(c)]));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--window-size=1280,720"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await page.click("#helpGo");
await new Promise((r) => setTimeout(r, 300));

// page side scores for every creature (uses the page's own deathScoreFor + medRatio)
const pageScores = await page.evaluate(() => {
  const out = {};
  for (const c of window.__abyssScreener.scPool()) { if (!c.fossil) out[c.id] = window.__abyssScreener.deathScoreFor(c, window.__abyssScreener.medRatio).score; }
  return { scores: out, med: window.__abyssScreener.medRatio };
});
console.log("medRatio node:", medRatio, "page:", pageScores.med);
let diffs = 0;
for (const [id, ns] of nodeScores) {
  const ps = pageScores.scores[id];
  if (ps !== ns) { diffs++; const c = ocean.creatures.find((x) => x.id === id); console.log("DIFF", c.symbol, "node", ns, "page", ps, "| volDays", !!c.volDays, "ratio", c.volumeRatio, "ch7", c.change7, "ch24", c.change24, "liq", c.pool?.liquidityUsd, "dying", c.dying); }
}
console.log("score diffs:", diffs, "of", nodeScores.size);

// what covers the panel close button?
await page.click("#screenerBtn");
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => { document.querySelector("#scBody .scRow").click(); });
await new Promise((r) => setTimeout(r, 600));
const cover = await page.evaluate(() => {
  const btn = document.getElementById("panelClose");
  const r = btn.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const cs = getComputedStyle(btn);
  return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, atPoint: el ? el.tagName + "#" + el.id + "." + el.className : "none", btnDisplay: cs.display, btnVisible: r.width > 0 && r.height > 0, panelScrollTop: document.getElementById("panel").scrollTop, panelClass: document.getElementById("panel").className };
});
console.log("close button cover check:", JSON.stringify(cover));
await browser.close();
console.log("DEBUG DONE");
