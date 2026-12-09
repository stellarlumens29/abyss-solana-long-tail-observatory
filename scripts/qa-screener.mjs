// QA for the ABYSS Screener: headless checks against the live local server.
// Verifies preset match counts against the same /api/ocean payload computed
// independently in node, URL hash round trip, row click, toolbar wiring,
// help bob motion, watermark docking, and that the API key never reaches the client.
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = "http://localhost:4173";
const CHROME = "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome";
const OUT = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; };

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const all = [...ocean.creatures, ...ocean.trench];
const maxLog = Math.log10(Math.max(...ocean.creatures.map((c) => c.mcap)));
const minLog = Math.log10(Math.min(...ocean.creatures.map((c) => c.mcap)));
const ZONES = [{ to: .16, name: "Sunlight Zone" }, { to: .42, name: "Twilight Zone" }, { to: .72, name: "Midnight Zone" }, { to: .90, name: "Abyssal Zone" }, { to: 1.01, name: "The Trench" }];
const zoneAt = (f) => ZONES.find((z) => f <= z.to).name;
function zoneOf(c) {
  if (c.fossil) return "The Trench";
  const d = 1 - (Math.log10(Math.max(c.mcap, 1)) - minLog) / Math.max(maxLog - minLog, .001);
  return zoneAt(.05 + d * .8);
}
const medRatio = median(ocean.creatures.map((c) => (c.volume || 0) / Math.max(c.mcap, 1)).filter((r) => r > 0));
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
const anomPass = (c) => c.volumeRatio != null ? c.volumeRatio >= 1.5 : c.anomalyScore >= Math.round(50 * Math.log2(1.5) + 50);
const EXPECT = {
  "Dawn Stirring": all.filter(anomPass).length,
  "The Last Flicker": all.filter((c) => !c.fossil && deathScore(c) >= 60).length,
  "Lanterns in the Dark": all.length,
  "Minnows With Muscle": all.filter((c) => c.mcap <= 1e8 && c.volume >= 1e4 && !c.dying).length,
  "Bones in the Trench": all.filter((c) => zoneOf(c) === "The Trench").length,
  "Rising Tide": all.filter((c) => (c.change24 || 0) >= 0).length,
  "The Undertow": all.filter((c) => (c.change24 || 0) < 0).length,
  "Whale Lane": all.filter((c) => c.volume >= 1e7).length,
  "Sunlit Giants": all.filter((c) => zoneOf(c) === "Sunlight Zone").length,
  "The Slow Sink": all.filter((c) => !c.fossil && deathScore(c) >= 40).length,
};
console.log("expected preset counts:", JSON.stringify(EXPECT));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--window-size=1280,720"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + String(e).slice(0, 200)));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text().slice(0, 200)); });

await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await page.waitForFunction(() => document.getElementById("stCount").textContent !== "n/a", { timeout: 30000 });
console.log("creatures shown:", await page.$eval("#stCount", (el) => el.textContent));

// key must never reach the client
const key = fs.readFileSync("/home/hatch/workspace/abyss/.env", "utf8").match(/COINGECKO_API_KEY=(.+)/)[1].trim();
const pageSrc = await page.content();
console.log("api key absent from page source:", !pageSrc.includes(key));
const oceanBody = await (await fetch(`${BASE}/api/ocean`)).text();
console.log("api key absent from /api/ocean:", !oceanBody.includes(key));

// help bob: transform must change across animation frames while help is open
const bob1 = await page.$eval("#help .card", (el) => el.style.transform || "(none)");
await new Promise((r) => setTimeout(r, 900));
const bob2 = await page.$eval("#help .card", (el) => el.style.transform || "(none)");
console.log("help card transform t0:", bob1, "| t+0.9s:", bob2, "| moving:", bob1 !== bob2);
await page.screenshot({ path: `${OUT}/abyss-screener-help-open.png` });
await page.click("#helpGo");
await new Promise((r) => setTimeout(r, 400));

// toolbar: every feature reachable
for (const id of ["helpBtn", "screenerBtn", "deathBtn", "sonarBtn2", "tmBtn", "journalBtn"]) {
  console.log("toolbar button present:", id, await page.$(`#${id}`) !== null);
}
// time machine button focuses the slider and flashes the panel
await page.click("#tmBtn");
await new Promise((r) => setTimeout(r, 200));
console.log("tm flash class:", await page.$eval("#timemachine", (el) => el.classList.contains("flash")),
  "| slider focused:", await page.evaluate(() => document.activeElement && document.activeElement.id === "tmSlider"));

// open screener, screenshot default state
await page.click("#screenerBtn");
await new Promise((r) => setTimeout(r, 500));
console.log("screener open:", await page.$eval("#screener", (el) => el.classList.contains("open")));
console.log("default count:", await page.$eval("#scCount", (el) => el.textContent));
console.log("default summary:", await page.$eval("#scSummary", (el) => el.textContent));
await page.screenshot({ path: `${OUT}/abyss-screener-panel.png` });

// every preset: click, read DOM count, compare with independent expectation
for (const name of Object.keys(EXPECT)) {
  await page.evaluate((n) => {
    [...document.querySelectorAll("#scPresets button")].find((b) => b.textContent === n).click();
  }, name);
  await new Promise((r) => setTimeout(r, 250));
  const dom = await page.$eval("#scCount", (el) => el.textContent);
  const domN = parseInt(dom.match(/\d+/)[0], 10);
  const summary = await page.$eval("#scSummary", (el) => el.textContent);
  const rows = await page.$$eval("#scBody .scRow", (els) => els.length);
  const ok = domN === EXPECT[name];
  console.log(`preset "${name}": dom=${domN} expected=${EXPECT[name]} rows=${rows} ${ok ? "MATCH" : "MISMATCH"} | ${summary.slice(0, 140)}`);
  if (name === "The Last Flicker") {
    await page.screenshot({ path: `${OUT}/abyss-screener-preset-about-to-die.png` });
    // creative checks: ocean dims the uncaught, Gekko narrates, ranks show
    await new Promise((r) => setTimeout(r, 3500));
    const dim = await page.evaluate(() => {
      const m = new Set(window.__abyssScreener.matchIds);
      let hit = [], miss = [];
      for (const rec of window.__abyssScreener.creatures3d) (m.has(rec.data.id) ? hit : miss).push(rec.dim);
      const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
      return { matched: hit.length, matchedDim: +avg(hit).toFixed(2), unmatchedDim: +avg(miss).toFixed(2), labelIds: window.__abyssScreener.labelIds.length };
    });
    console.log(`ocean dim: matched=${dim.matched} avgDim=${dim.matchedDim} (want ~1) unmatchedAvgDim=${dim.unmatchedDim} (want <0.5) labelIds=${dim.labelIds} (want <=8)`);
    const bubble = await page.$eval("#bubble", (el) => el.textContent);
    console.log("gekko narrates catch:", bubble.includes("3 creatures match"), "| bubble:", bubble.slice(0, 160));
    const ranks = await page.$$eval("#scBody .scRank", (els) => els.map((e) => e.textContent).join(","));
    console.log("rank badges on rows:", ranks);
    await page.screenshot({ path: `${OUT}/abyss-screener-ocean-dimmed.png` });
  }
  if (name === "Dawn Stirring") await page.screenshot({ path: `${OUT}/abyss-screener-preset-waking-up.png` });
  if (name === "Minnows With Muscle") await page.screenshot({ path: `${OUT}/abyss-screener-preset-cheap-alive.png` });
}

// hash updates after a preset, and copy link target is the full URL
const hash = await page.evaluate(() => location.hash);
console.log("hash after preset:", hash);

// row click opens the creature data panel
await page.evaluate(() => { document.querySelector("#scBody .scRow").click(); });
await new Promise((r) => setTimeout(r, 1500));
console.log("row click opened panel:", await page.$eval("#panel", (el) => el.classList.contains("open")),
  "| panel name:", await page.$eval("#pName", (el) => el.textContent),
  "| computed transform:", await page.$eval("#panel", (el) => getComputedStyle(el).transform));
await page.screenshot({ path: `${OUT}/abyss-screener-row-panel.png` });
await page.evaluate(() => document.getElementById("panelClose").click());
await new Promise((r) => setTimeout(r, 600));
console.log("panel closed after X:", await page.$eval("#panel", (el) => !el.classList.contains("open")));

// clear all resets to the full ocean
await page.evaluate(() => document.getElementById("screenerBtn").click());
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(() => document.getElementById("scClear").click());
await new Promise((r) => setTimeout(r, 250));
console.log("after clear all:", await page.$eval("#scCount", (el) => el.textContent), "| hash:", await page.evaluate(() => location.hash));

// URL round trip: fresh load with a hash filter reopens the same screen
// (query ?x=1 forces a real reload: same URL plus only a hash change would not reload)
await page.goto(BASE + "/?x=1#screener=death=high&sort=death", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await new Promise((r) => setTimeout(r, 800));
console.log("hash load: screener open:", await page.$eval("#screener", (el) => el.classList.contains("open")),
  "| death select:", await page.$eval("#scDeath", (el) => el.value),
  "| count:", await page.$eval("#scCount", (el) => el.textContent));
await page.screenshot({ path: `${OUT}/abyss-screener-hash-load.png` });

// watermark docking: inject the recorder helper, open the data panel, check position
const rec = fs.readFileSync("/home/hatch/workspace/abyss/scripts/record-demo-v3.mjs", "utf8");
const helperSrc = rec.match(/const INJECT_HELPERS = `([\s\S]*?)`;/)[1].replace("${JSON.stringify(MONTHS)}", JSON.stringify(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]));
await page.evaluate(helperSrc);
await new Promise((r) => setTimeout(r, 200));
const wmClosed = await page.$eval("#__wm", (el) => el.style.right);
await page.evaluate(() => document.getElementById("panel").classList.add("open"));
await new Promise((r) => setTimeout(r, 200));
const wmOpen = await page.$eval("#__wm", (el) => el.style.right);
console.log("watermark right when panel closed:", wmClosed, "| when open:", wmOpen, "| docks clear:", wmOpen === "390px" && wmClosed === "14px");
await page.screenshot({ path: `${OUT}/abyss-screener-watermark-panel-open.png` });

console.log("page errors:", errors.length ? errors.join(" | ") : "none");
await browser.close();
console.log("QA DONE");
