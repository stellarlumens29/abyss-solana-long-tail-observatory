// ABYSS full demo, resilient edition: deterministic frame-stepped capture at
// exactly 24 fps (virtual clock, same method as record-teaser.mjs), with
// crash recovery. If Chrome's target dies mid-run (VM memory pressure), the
// browser is relaunched, page state is reconstructed deterministically from
// the timeline (dive depth is a pure function of frame index; UI triggers
// replay in order), and capture resumes at the failed frame.
// Existing contiguous frames in the frames dir are kept and resumed from.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const FRAMES = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files/demo-frames";
const TOTAL = 1632; // 68 s at 24 fps
const REPORT_START = 1452;
fs.mkdirSync(FRAMES, { recursive: true });
const t00 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t00) / 1000).toFixed(0)}s]`, ...a);
const framePath = (i) => `${FRAMES}/f${String(i).padStart(5, "0")}.jpg`;

// contiguous prefix of already-captured frames
let startFrame = 0;
while (fs.existsSync(framePath(startFrame))) startFrame++;
log("existing contiguous frames:", startFrame, "-> resuming at", startFrame);

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const tagIds = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 2).map((c) => c.id);
log("pre-tagged:", tagIds.join(", "));

const CHROME = process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome";
let browser = null, page = null, needsRelaunch = true;

async function launch() {
  if (browser) { try { await browser.close(); } catch { /* noop */ } }
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 1800000,
    args: ["--no-sandbox", "--disable-gpu-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--window-size=1280,720"],
  });
  browser.on("disconnected", () => { needsRelaunch = true; });
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  page.on("pageerror", (e) => log("PAGEERROR:", String(e).slice(0, 200)));
  await page.evaluateOnNewDocument((ids) => {
    try { localStorage.setItem("abyss_tagged", JSON.stringify(ids)); } catch (e) { /* noop */ }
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
  needsRelaunch = false;
}

async function loadAppAndDirector() {
  await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
  await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}" });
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
  if (!ready) throw new Error("scene never became ready");
  await page.evaluate(() => {
    window.__tracked = 0.04;
    window.__done = {};
    const fire = (key, fn) => { if (!window.__done[key]) { window.__done[key] = true; fn(); } };
    window.__profile = (t) => {
      const ss = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
      if (t < 6) return 0.04;
      if (t < 22) return 0.04 + 0.89 * ss((t - 6) / 16);
      if (t < 26) return 0.93;
      if (t < 27.5) return 0.93 - 0.03 * ss((t - 26) / 1.5);
      return 0.90;
    };
    window.__triggers = [
      [4, "help", () => document.getElementById("helpGo").click()],
      [27.5, "sonar", () => document.getElementById("sonarBtn").click()],
      [33.5, "panel", () => { const r = document.querySelector("#contactsBody .row"); if (r) r.click(); }],
      [41.5, "panelClose", () => document.getElementById("panelClose").click()],
      [42, "journal", () => document.getElementById("journalBtn").click()],
      [49, "journalClose", () => document.getElementById("journalClose").click()],
      [49.5, "tmBack", () => { const s = document.getElementById("tmSlider"); s.value = Math.max(0, +s.max - 3); s.dispatchEvent(new Event("input", { bubbles: true })); }],
      [56.5, "tmToday", () => { const s = document.getElementById("tmSlider"); s.value = +s.max; s.dispatchEvent(new Event("input", { bubbles: true })); }],
    ];
    window.__director = (i) => {
      const t = i / 24;
      const target = window.__profile(t);
      const delta = target - window.__tracked;
      if (Math.abs(delta) > 1e-7) {
        window.dispatchEvent(new WheelEvent("wheel", { deltaY: delta / 0.00042 }));
        window.__tracked = target;
      }
      window.dispatchEvent(new PointerEvent("pointermove", {
        clientX: 640 + 115 * Math.sin(t * 0.22), clientY: 360 + 36 * Math.sin(t * 0.17 + 1.3),
      }));
      for (const [tt, key, fn] of window.__triggers) if (t >= tt) fire(key, fn);
    };
  });
}

// reconstruct state for resuming at frame idx: set camera depth from the
// profile, replay every trigger scheduled at or before idx, settle the loop
async function reconstruct(idx) {
  if (idx <= 0) return;
  await page.evaluate((i) => {
    const t = i / 24;
    const target = window.__profile(t);
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: (target - 0.04) / 0.00042 }));
    window.__tracked = target;
    for (const [tt, key, fn] of window.__triggers) {
      if (t >= tt && !window.__done[key]) { window.__done[key] = true; try { fn(); } catch (e) { /* noop */ } }
    }
  }, idx);
  for (let k = 0; k < 60; k++) await page.evaluate((i) => { window.__director(i); window.__stepFrame(); }, idx);
  log("state reconstructed for frame", idx);
}

const fatal = (e) => /Target closed|detached|Session closed|Protocol error|Connection closed|Browser has disconnected/i.test(String(e));
async function recover(idx) {
  log("recovering at frame", idx);
  await launch();
  if (idx >= REPORT_START) {
    await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
  } else {
    await loadAppAndDirector();
    await reconstruct(idx);
  }
  log("recovered");
}

const capture = async (i) => {
  const buf = await page.screenshot({ type: "jpeg", quality: 88 });
  fs.writeFileSync(framePath(i), buf);
};
const guarded = async (fn) => { try { return await fn(); } catch (e) { log("check failed:", String(e).slice(0, 120)); return "(check failed)"; } };

await launch();
if (startFrame >= REPORT_START) {
  await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
} else if (startFrame > 0) {
  await loadAppAndDirector();
  await reconstruct(startFrame);
} else {
  await loadAppAndDirector();
  for (let k = 0; k < 36; k++) await page.evaluate(() => window.__stepFrame());
  log("warm-up done");
}
log("capturing from frame", startFrame, "to", TOTAL);

let reportScrollMax = null;
for (let i = startFrame; i < TOTAL; i++) {
  if (i === REPORT_START && startFrame < REPORT_START) {
    try {
      await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
    } catch (e) { if (fatal(e)) { await recover(i); } else throw e; }
    reportScrollMax = null;
  }
  let attempts = 0;
  for (;;) {
    try {
      if (needsRelaunch) throw new Error("Target closed (disconnect flag)");
      if (i < REPORT_START) {
        await page.evaluate((idx) => { window.__director(idx); window.__stepFrame(); }, i);
      } else {
        if (reportScrollMax === null) reportScrollMax = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - 720));
        const j = i - REPORT_START, n = TOTAL - REPORT_START;
        await page.evaluate((y) => { window.scrollTo(0, y); if (window.__stepFrame) window.__stepFrame(); }, Math.round(reportScrollMax * (n <= 1 ? 0 : j / (n - 1))));
      }
      await capture(i);
      break;
    } catch (e) {
      attempts++;
      log("frame", i, "attempt", attempts, "error:", String(e).slice(0, 140));
      if (attempts > 6) { console.error("frame", i, "unrecoverable"); process.exit(1); }
      if (fatal(e) || needsRelaunch) { await recover(i); if (i >= REPORT_START) reportScrollMax = null; }
    }
  }
  if (i === 700) log("contacts first row:", await guarded(() => page.evaluate(() => { const r = document.querySelector("#contactsBody .row"); return r ? r.textContent.trim().slice(0, 90) : "(none)"; })));
  if (i === 900) log("panel:", await guarded(() => page.evaluate(() => {
    const n = document.getElementById("pName"), s = document.getElementById("pSym"), pool = document.getElementById("pPool");
    return `${s ? s.textContent : "?"} ${n ? n.textContent : "?"} | pool: ${pool ? pool.textContent.trim().slice(0, 90) : "(none)"}`;
  })));
  if (i === 1100) log("journal entries:", await guarded(() => page.evaluate(() => document.querySelectorAll("#journalBody .entry").length)));
  if (i === 1250) log("time machine label:", await guarded(() => page.evaluate(() => document.getElementById("tmLabel").textContent.trim())));
  if (i % 120 === 119) log("captured", i + 1, "/", TOTAL);
}
log("capture done");
await browser.close().catch(() => {});
console.log("DEMO CAPTURE COMPLETE");
