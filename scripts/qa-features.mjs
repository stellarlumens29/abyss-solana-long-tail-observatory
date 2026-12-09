// QA for the ABYSS eight new features: search, track record, alarms, compare,
// share creature + share expedition, new arrivals, lite mode, ID/EN toggle.
// Headless checks against the local server on port 4174. Every number shown in
// the DOM is checked against the same live /api/ocean, /api/trackrecord and
// /api/history payloads, computed independently in node.
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = "http://localhost:4174";
const CHROME = "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome";
const OUT = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const track = await (await fetch(`${BASE}/api/trackrecord`)).json();
const hist = await (await fetch(`${BASE}/api/history`)).json();
const all = [...ocean.creatures, ...ocean.trench];
const byId = new Map(all.map((c) => [c.id, c]));
const top = ocean.creatures[0];
console.log("live ocean:", ocean.creatures.length, "creatures +", ocean.trench.length, "fossils; top:", top.symbol, "price", top.price, "anomaly", top.anomalyScore);
console.log("track record api:", JSON.stringify({ wins: track.wins, losses: track.losses, watching: track.watching, called: track.called, accuracy: track.accuracy }));

// independent arrivals expectation: snapshot days only, first seen after the oldest snapshot
const snapDays = hist.days.filter((d) => d.kind === "snapshot");
const oldestSnap = snapDays[0].date;
const firstSeen = new Map();
for (const d of snapDays) for (const c of [...(d.creatures || []), ...(d.trench || [])]) if (!firstSeen.has(c.id)) firstSeen.set(c.id, d.date);
const today = snapDays[snapDays.length - 1].date;
const todayMs = new Date(today + "T00:00:00Z").getTime();
const expectArrivals = all.filter((c) => { const f = firstSeen.get(c.id); return f && f !== oldestSnap; })
  .map((c) => ({ id: c.id, symbol: c.symbol, first: firstSeen.get(c.id), days: Math.round((todayMs - new Date(firstSeen.get(c.id) + "T00:00:00Z").getTime()) / 864e5), anomaly: c.anomalyScore }));
console.log("expected arrivals:", JSON.stringify(expectArrivals), "| oldest snapshot:", oldestSnap);

// independent check of one DIED pick against raw history
const histByDay = new Map(hist.days.map((d) => [d.date, new Map([...(d.creatures || []), ...(d.trench || [])].map((c) => [c.id, c]))]));
let diedCheck = "no died pick found";
for (const day of track.days) for (const p of day.picks) {
  if (p.outcome.verdict !== "died") continue;
  const later = hist.days.filter((d) => d.date > day.date);
  let proof = null;
  for (const ld of later) {
    const m = histByDay.get(ld.date);
    const c = m.get(p.id);
    if (c && c.fossil) { proof = `fossil in ${ld.date}`; break; }
    if (c && c.volume != null && c.volume < 5000) { proof = `volume ${c.volume} in ${ld.date}`; break; }
  }
  diedCheck = `${p.symbol} picked ${day.date} -> DIED (${p.outcome.why}) | raw proof: ${proof || "NONE FOUND"}`;
  break;
}
console.log("died pick check:", diedCheck);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--window-size=1280,720"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text().slice(0, 300)); });

await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await page.waitForFunction(() => document.getElementById("stCount").textContent !== "n/a", { timeout: 30000 });
console.log("creatures shown:", await page.$eval("#stCount", (el) => el.textContent));

// key must never reach the client
const key = fs.readFileSync("/home/hatch/workspace/abyss/.env", "utf8").match(/COINGECKO_API_KEY=(.+)/)[1].trim();
const pageSrc = await page.content();
console.log("api key absent from page source:", !pageSrc.includes(key));
console.log("api key absent from /api/trackrecord:", !(await (await fetch(`${BASE}/api/trackrecord`)).text()).includes(key));

// dismiss the first-visit help card
await page.click("#helpGo");
await sleep(400);

/* ---------- 1. SEARCH ---------- */
await page.type("#searchInput", top.symbol, { delay: 20 });
await sleep(300);
const searchRows = await page.$$eval("#searchResults .sRow", (els) => els.map((el) => el.dataset.id));
const searchOk = searchRows.length > 0 && searchRows.every((id) => { const c = byId.get(id); return c.symbol.toLowerCase().includes(top.symbol.toLowerCase()) || c.name.toLowerCase().includes(top.symbol.toLowerCase()); });
console.log(`search "${top.symbol}": rows=${searchRows.length} first=${searchRows[0]} allMatchQuery=${searchOk}`);
await page.screenshot({ path: `${OUT}/abyss-features-search.png` });
// no match case
await page.evaluate(() => { document.getElementById("searchInput").value = ""; });
await page.type("#searchInput", "zzzzqqq", { delay: 20 });
await sleep(300);
const noMatch = await page.$eval("#searchResults", (el) => el.textContent);
console.log("search no match text:", JSON.stringify(noMatch));
// "/" shortcut focuses search
await page.evaluate(() => document.getElementById("searchInput").value = "");
await page.evaluate(() => document.getElementById("searchInput").blur());
await page.keyboard.press("/");
await sleep(200);
console.log("slash focuses search:", await page.evaluate(() => document.activeElement && document.activeElement.id === "searchInput"));
// jump: type top symbol, click first row, panel must open with that creature
await page.type("#searchInput", top.symbol, { delay: 20 });
await sleep(300);
await page.evaluate(() => document.querySelector("#searchResults .sRow").click());
await sleep(1800);
const panelSym = await page.$eval("#pSym", (el) => el.textContent);
const panelPrice = await page.$eval("#pPrice", (el) => el.textContent);
console.log("search jump: panel open:", await page.$eval("#panel", (el) => el.classList.contains("open")), "| pSym:", panelSym, "| pPrice:", panelPrice, "| live price:", top.price);

/* ---------- 2. TRACK RECORD ---------- */
await page.click("#trackBtn");
await sleep(900);
const trackBig = await page.$eval("#trackBody .big", (el) => el.textContent);
const trackRows = await page.$$eval("#trackBody .lRow", (els) => els.length);
const trackTotal = track.wins + track.losses + track.watching;
console.log("track record panel:", JSON.stringify(trackBig), "| rows:", trackRows, "expected picks:", trackTotal, "| api accuracy:", track.accuracy, "| arithmetic ok:", track.called === track.wins + track.losses && Math.abs(track.accuracy - track.wins / Math.max(track.called, 1)) < 0.005);
const backfillLabels = await page.$$eval("#trackBody .kind.bf", (els) => els.length);
console.log("track record BACKFILL day labels:", backfillLabels, "(expect 5 backfill days)");
await page.screenshot({ path: `${OUT}/abyss-features-trackrecord.png` });
await page.click("#trackClose");
await sleep(300);

/* ---------- 3. ALARMS ---------- */
// panel is still open for the top creature; set a price-below alarm far above the live price so it fires at once
const alarmVal = (top.price * 10).toFixed(6);
await page.select("#alType", "priceBelow");
await page.type("#alValue", alarmVal);
await page.evaluate(() => { const p = document.getElementById("panel"); p.scrollTop = p.scrollHeight; });
await sleep(300);
await page.click("#alAdd");
await sleep(800);
await page.click("#alarmsBtn");
await sleep(600);
const alarmRows = await page.$$eval("#alarmsBody .lRow", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").slice(0, 160)));
console.log("alarm rows after set:", JSON.stringify(alarmRows));
const bubble = await page.$eval("#bubble", (el) => el.textContent);
console.log("gekko announced alarm:", bubble.includes(top.symbol) && /crossed|fired|alarm/i.test(bubble), "| bubble:", bubble.slice(0, 200));
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("abyss_alarms") || "[]"));
console.log("alarm in localStorage:", stored.length, "firedAt:", stored[0] && stored[0].firedAt ? stored[0].firedAt : "(not fired)");
await page.screenshot({ path: `${OUT}/abyss-features-alarms.png` });
// delete it again so no test residue stays
await page.evaluate(() => document.querySelector("#alarmsBody [data-del]").click());
await sleep(400);
console.log("alarm deleted, empty state:", await page.$eval("#alarmsBody", (el) => el.textContent.trim().slice(0, 80)));
await page.click("#alarmsClose");
await sleep(300);

/* ---------- 4. COMPARE ---------- */
// side A from the open panel
await page.evaluate(() => document.getElementById("cmpBtn").click());
await sleep(400);
const cmpBtnA = await page.$eval("#cmpBtn", (el) => el.textContent);
console.log("compare side A set, button now:", cmpBtnA);
// side B: search a different creature and hit its ⇄ button
const second = ocean.creatures.find((c) => c.id !== top.id && c.symbol !== top.symbol);
await page.evaluate(() => { document.getElementById("searchInput").value = ""; });
await page.type("#searchInput", second.symbol, { delay: 20 });
await sleep(300);
await page.evaluate(() => document.querySelector("#searchResults .sCmp").click());
await sleep(900);
const cmpOpen = await page.$eval("#compare", (el) => el.classList.contains("open"));
const cmpHeads = await page.$$eval("#compareBody .col h3", (els) => els.map((e) => e.textContent));
const cmpVerdict = await page.$eval("#compareBody .verdict", (el) => el.textContent);
console.log("compare open:", cmpOpen, "| sides:", JSON.stringify(cmpHeads), "| verdict:", cmpVerdict);
// verify the numbers in the compare table against the live payload
const cmpTables = await page.$$eval("#compareBody .col table", (els) => els.map((t) => [...t.querySelectorAll("tr")].map((r) => [...r.querySelectorAll("td")].map((d) => d.textContent))));
const parseNum = (s) => {
  const m = String(s).replace(/[$,%]/g, "").match(/(-?[\d.]+)\s*([KMBT])?/);
  if (!m) return NaN;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2]] || 1;
  return parseFloat(m[1]) * mult;
};
const closeEnough = (shown, real) => { if (!isFinite(shown) || real == null) return shown === real; const scale = Math.abs(real) < 1 ? 0.01 : Math.abs(real) * 0.03; return Math.abs(shown - real) <= scale; };
for (let i = 0; i < 2; i++) {
  const c = i === 0 ? byId.get(top.id) : byId.get(second.id);
  const rows = Object.fromEntries(cmpTables[i]);
  const checks = {
    price: closeEnough(parseNum(rows["Price"]), c.price),
    rank: rows["Market cap rank"] === "#" + c.rank,
    vol: closeEnough(parseNum(rows["24h volume"]), c.volume),
    mcap: closeEnough(parseNum(rows["Market cap"]), c.mcap),
    anomaly: parseNum(rows["Anomaly score"]) === c.anomalyScore,
  };
  console.log(`compare ${c.symbol} numbers vs live:`, JSON.stringify(checks), "| all ok:", Object.values(checks).every(Boolean));
}
await page.screenshot({ path: `${OUT}/abyss-features-compare.png` });
// swap flips the sides
await page.evaluate(() => document.getElementById("cmpSwap").click());
await sleep(400);
console.log("after swap sides:", JSON.stringify(await page.$$eval("#compareBody .col h3", (els) => els.map((e) => e.textContent))));
await page.evaluate(() => document.getElementById("cmpClear").click());
await sleep(300);
console.log("after clear, empty state shown:", (await page.$eval("#compareBody", (el) => el.textContent)).includes("Pick a creature"));
await page.click("#cmpClose");
await sleep(300);

/* ---------- 5. SHARE ---------- */
// fresh load with a creature hash must open that creature's panel
await page.goto(BASE + "/?x=2#creature=" + encodeURIComponent(second.id), { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await sleep(2000);
console.log("creature hash load: panel open:", await page.$eval("#panel", (el) => el.classList.contains("open")), "| pSym:", await page.$eval("#pSym", (el) => el.textContent), "| help stayed closed:", await page.evaluate(() => !document.getElementById("help").classList.contains("open")));
await page.screenshot({ path: `${OUT}/abyss-features-share-creature.png` });
// copy link button: grant clipboard and read what it wrote
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(BASE, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
await page.evaluate(() => document.getElementById("shareBtn").click());
await sleep(600);
const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => "(clipboard read failed)"));
console.log("copy link clipboard:", clip, "| matches creature hash:", clip === BASE + "/#creature=" + encodeURIComponent(second.id));
// tag two creatures, copy expedition link, fresh load must reopen the same tagged set
await page.evaluate(() => document.getElementById("tagBtn").click());
await sleep(200);
await page.evaluate(() => document.getElementById("panelClose").click());
await sleep(300);
await page.evaluate((sym) => { document.getElementById("searchInput").value = sym; }, top.symbol);
await page.evaluate(() => { const inp = document.getElementById("searchInput"); inp.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(400);
await page.evaluate(() => document.querySelector("#searchResults .sRow").click());
await sleep(1500);
await page.evaluate(() => document.getElementById("tagBtn").click());
await sleep(300);
await page.evaluate(() => document.getElementById("journalBtn").click());
await sleep(500);
await page.evaluate(() => document.getElementById("expCopy").click());
await sleep(600);
const expClip = await page.evaluate(() => navigator.clipboard.readText().catch(() => "(clipboard read failed)"));
console.log("expedition clipboard:", expClip);
const expIds = expClip.split("#expedition=")[1];
await page.goto(BASE + "/?x=3#expedition=" + expIds, { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await sleep(1500);
console.log("expedition hash load: journal open:", await page.$eval("#journal", (el) => el.classList.contains("open")), "| tagged count:", await page.$eval("#tagCount", (el) => el.textContent), "| entries:", await page.$$eval("#journalBody .entry", (els) => els.length));
await page.screenshot({ path: `${OUT}/abyss-features-share-expedition.png` });

/* ---------- 6. NEW ARRIVALS ---------- */
await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(() => document.getElementById("loading").style.display === "none", { timeout: 60000 });
await sleep(1500);
await page.evaluate(() => { const h = document.getElementById("help"); if (h.classList.contains("open")) document.getElementById("helpGo").click(); });
await sleep(300);
await page.click("#arrivalsBtn");
await sleep(800);
const arrRows = await page.$$eval("#arrivalsBody .lRow", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").slice(0, 160)));
console.log("arrivals rows:", JSON.stringify(arrRows), "| expected:", JSON.stringify(expectArrivals.map((a) => a.symbol)));
console.log("arrivals badge:", await page.$eval("#arrivalsCount", (el) => el.textContent));
await page.screenshot({ path: `${OUT}/abyss-features-arrivals.png` });
await page.click("#arrivalsClose");
await sleep(300);

/* ---------- 7. LITE MODE ---------- */
const rayBefore = await page.evaluate(() => window.__abyssFeatures.rayOpacity);
const snowBefore = await page.evaluate(() => window.__abyssFeatures.snowVisible);
await page.click("#liteBtn");
await sleep(1500);
const rayAfter = await page.evaluate(() => window.__abyssFeatures.rayOpacity);
const snowAfter = await page.evaluate(() => window.__abyssFeatures.snowVisible);
const liteBtnText = await page.$eval("#liteBtn", (el) => el.textContent);
console.log("lite mode: ray opacity", rayBefore.toFixed(3), "->", rayAfter.toFixed(3), "| snow layers visible", JSON.stringify(snowBefore), "->", JSON.stringify(snowAfter), "| button:", liteBtnText, "| static button visible:", await page.$eval("#staticBtn", (el) => el.style.display !== "none"));
await page.click("#staticBtn");
await sleep(400);
console.log("static bg on:", await page.evaluate(() => window.__abyssFeatures.staticBg));
await page.screenshot({ path: `${OUT}/abyss-features-lite.png` });
await page.click("#staticBtn");
await page.click("#liteBtn");
await sleep(600);
console.log("lite back off, ray opacity:", (await page.evaluate(() => window.__abyssFeatures.rayOpacity)).toFixed(3));

/* ---------- 8. ID / EN TOGGLE ---------- */
await page.evaluate(() => window.__abyssFeatures.setLang("id"));
await sleep(700);
const idLabels = {
  screener: await page.$eval("#screenerBtn", (el) => el.textContent),
  death: await page.$eval("#deathBtn", (el) => el.textContent),
  alarms: await page.$eval("#alarmsBtn", (el) => el.textContent),
  track: await page.$eval("#trackBtn", (el) => el.textContent),
  arrivals: await page.$eval("#arrivalsBtn", (el) => el.textContent),
  lite: await page.$eval("#liteBtn", (el) => el.textContent),
  lang: await page.$eval("#langBtn", (el) => el.textContent),
  help: await page.$eval("#helpBtn", (el) => el.textContent),
};
console.log("ID labels:", JSON.stringify(idLabels));
await page.screenshot({ path: `${OUT}/abyss-features-lang-id.png` });
// dash check on the visible copy, both languages (URLs and data values exempt)
async function dashCheck(label) {
  const text = await page.evaluate(() => document.body.innerText);
  const stripped = text.replace(/https?:\/\/\S+/g, " ").replace(/-?\d[\d.,%]*/g, " ");
  const hits = [...stripped.matchAll(/[-–—]/g)].map((m) => { const i = m.index; return stripped.slice(Math.max(0, i - 25), i + 25).replace(/\n/g, " "); });
  console.log(`dash check ${label}: dash chars in visible copy (excl urls/numbers) = ${hits.length}`, hits.length ? JSON.stringify(hits.slice(0, 5)) : "");
}
await dashCheck("ID");
await page.evaluate(() => window.__abyssFeatures.setLang("en"));
await sleep(700);
console.log("EN labels back:", await page.$eval("#screenerBtn", (el) => el.textContent), "|", await page.$eval("#trackBtn", (el) => el.textContent));
await dashCheck("EN");

console.log("page errors:", errors.length ? errors.join(" | ") : "none");
await browser.close();
console.log("QA DONE");
