// ABYSS full demo: deterministic frame-stepped capture at exactly 24 fps.
// Same proven method as record-teaser.mjs: a virtual clock overrides
// performance.now + requestAnimationFrame, advancing exactly 1000/24 ms per
// captured frame, so pacing is constant by construction on this slow VM.
// Timeline (1632 frames = 68.0 s): Gekko help intro -> slow dive surface to
// trench -> sonar ping (Rex contacts) -> TRUMP data panel with pool ->
// expedition journal -> fossil time machine (backfill day, then back to
// today) -> daily deep dive poster page as closing shot.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const FRAMES = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files/demo-frames";
const TOTAL = 1632; // 68 s at 24 fps
const REPORT_START = 1452; // frame index where the /report segment begins
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const t00 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t00) / 1000).toFixed(0)}s]`, ...a);

// pre-tag the two brightest creatures so the expedition journal has entries
const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const tagIds = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 2).map((c) => c.id);
log("pre-tagged:", tagIds.join(", "));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  protocolTimeout: 1800000,
  args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--window-size=1280,720"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on("pageerror", (e) => log("PAGEERROR:", String(e).slice(0, 200)));

await page.evaluateOnNewDocument((ids) => {
  try { localStorage.setItem("abyss_tagged", JSON.stringify(ids)); } catch (e) { /* noop */ }
  // NOTE: abyss_seen_help deliberately NOT set, the help intro must be open.
  window.__vtNow = 0;
  window.__rafQ = [];
  performance.now = () => window.__vtNow;
  window.requestAnimationFrame = (cb) => { window.__rafQ.push(cb); return window.__rafQ.length; };
  window.cancelAnimationFrame = (id) => { if (id >= 1 && id <= window.__rafQ.length) window.__rafQ[id - 1] = null; };
  window.__stepFrame = () => {
    window.__vtNow += 1000 / 24;
    const q = window.__rafQ; window.__rafQ = [];
    for (const cb of q) { if (cb) { try { cb(window.__vtNow); } catch (e) { window.__lastErr = String((e && e.stack) || e); } } }
  };
}, tagIds);

await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}" });

// step until the scene is fully ready: loading hidden, brightest stat set,
// history loaded (time machine label resolved), help intro open
let ready = false;
for (let k = 0; k < 600 && !ready; k++) {
  await page.evaluate(() => window.__stepFrame());
  ready = await page.evaluate(() => {
    const l = document.getElementById("loading");
    const tm = document.getElementById("tmLabel");
    return l && l.style.display === "none"
      && !!document.getElementById("stBright").textContent
      && tm && !/Loading/.test(tm.textContent)
      && document.getElementById("help").classList.contains("open");
  });
}
if (!ready) { console.error("scene never became ready"); process.exit(1); }
log("scene ready, help intro open");

// page-side director on virtual time: dive profile, pointer drift, UI triggers
await page.evaluate(() => {
  window.__tracked = 0.04;
  window.__done = {};
  const fire = (key, fn) => { if (!window.__done[key]) { window.__done[key] = true; fn(); } };
  window.__director = (i) => {
    const t = i / 24;
    const ss = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
    let target;
    if (t < 6) target = 0.04;
    else if (t < 22) target = 0.04 + 0.89 * ss((t - 6) / 16);
    else if (t < 26) target = 0.93;
    else if (t < 27.5) target = 0.93 - 0.03 * ss((t - 26) / 1.5);
    else target = 0.90;
    const delta = target - window.__tracked;
    if (Math.abs(delta) > 1e-7) {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: delta / 0.00042 }));
      window.__tracked = target;
    }
    window.dispatchEvent(new PointerEvent("pointermove", {
      clientX: 640 + 115 * Math.sin(t * 0.22), clientY: 360 + 36 * Math.sin(t * 0.17 + 1.3),
    }));
    if (t >= 4) fire("help", () => document.getElementById("helpGo").click());
    if (t >= 27.5) fire("sonar", () => document.getElementById("sonarBtn").click());
    if (t >= 33.5) fire("panel", () => { const r = document.querySelector("#contactsBody .row"); if (r) r.click(); });
    if (t >= 41.5) fire("panelClose", () => document.getElementById("panelClose").click());
    if (t >= 42) fire("journal", () => document.getElementById("journalBtn").click());
    if (t >= 49) fire("journalClose", () => document.getElementById("journalClose").click());
    if (t >= 49.5) fire("tmBack", () => {
      const s = document.getElementById("tmSlider");
      s.value = Math.max(0, +s.max - 3);
      s.dispatchEvent(new Event("input", { bubbles: true }));
    });
    if (t >= 56.5) fire("tmToday", () => {
      const s = document.getElementById("tmSlider");
      s.value = +s.max;
      s.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
});

// warm-up: settle the render loop (not captured)
for (let k = 0; k < 36; k++) await page.evaluate(() => window.__stepFrame());
log("warm-up done, capturing", TOTAL, "frames");

let errors = 0;
const capture = async (i) => {
  const buf = await page.screenshot({ type: "jpeg", quality: 88 });
  fs.writeFileSync(`${FRAMES}/f${String(i).padStart(5, "0")}.jpg`, buf);
};

for (let i = 0; i < REPORT_START; i++) {
  try {
    await page.evaluate((idx) => { window.__director(idx); window.__stepFrame(); }, i);
    await capture(i);
  } catch (e) { errors++; log("frame", i, "error:", String(e).slice(0, 160)); }
  if (i === 700) log("contacts first row:", await page.evaluate(() => { const r = document.querySelector("#contactsBody .row"); return r ? r.textContent.trim().slice(0, 90) : "(none)"; }));
  if (i === 900) log("panel:", await page.evaluate(() => {
    const n = document.getElementById("pName"), s = document.getElementById("pSym"), pool = document.getElementById("pPool");
    return `${s ? s.textContent : "?"} ${n ? n.textContent : "?"} | pool: ${pool ? pool.textContent.trim().slice(0, 90) : "(none)"}`;
  }));
  if (i === 1100) log("journal entries:", await page.evaluate(() => document.querySelectorAll("#journalBody .entry").length));
  if (i === 1250) log("time machine label:", await page.evaluate(() => document.getElementById("tmLabel").textContent.trim()));
  if (i % 120 === 119) log("captured", i + 1, "/", TOTAL);
}

// closing segment: the daily deep dive poster page, slow scroll if scrollable
await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
const scrollMax = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - 720));
log("report page loaded, scrollable px:", scrollMax);
const reportFrames = TOTAL - REPORT_START;
for (let j = 0; j < reportFrames; j++) {
  const i = REPORT_START + j;
  try {
    await page.evaluate((y) => { window.scrollTo(0, y); if (window.__stepFrame) window.__stepFrame(); }, Math.round(scrollMax * (reportFrames <= 1 ? 0 : j / (reportFrames - 1))));
    await capture(i);
  } catch (e) { errors++; log("frame", i, "error:", String(e).slice(0, 160)); }
  if (j % 60 === 59) log("captured", i + 1, "/", TOTAL);
}
log("capture done, errors:", errors, "page err:", await page.evaluate(() => window.__lastErr || null).catch(() => null));
await browser.close();
console.log("DEMO CAPTURE COMPLETE");
