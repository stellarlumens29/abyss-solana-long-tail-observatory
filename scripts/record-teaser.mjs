// ABYSS X teaser: deterministic frame-stepped capture at exactly 24 fps.
// Virtual clock overrides performance.now + requestAnimationFrame, so every
// captured frame advances the scene by exactly 1000/24 ms — constant pacing
// by construction, immune to this VM's slow software rendering.
// Timeline (720 frames = 30.0 s): surface hold -> slow cinematic dive to the
// trench -> sonar ping with Rex contacts -> brightest creature data panel.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const FRAMES = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files/teaser-frames";
const TOTAL = 720; // 30 s at 24 fps
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const t00 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t00) / 1000).toFixed(0)}s]`, ...a);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  protocolTimeout: 1800000,
  args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--window-size=1280,720"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on("pageerror", (e) => log("PAGEERROR:", String(e).slice(0, 200)));

await page.evaluateOnNewDocument(() => {
  try { localStorage.setItem("abyss_seen_help", "1"); } catch (e) { /* noop */ }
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
});

await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}" });
if (await page.evaluate(() => document.getElementById("help").classList.contains("open"))) {
  await page.evaluate(() => document.getElementById("helpGo").click());
}

let ready = false;
for (let k = 0; k < 400 && !ready; k++) {
  await page.evaluate(() => window.__stepFrame());
  ready = await page.evaluate(() => {
    const l = document.getElementById("loading");
    return l && l.style.display === "none" && !!document.getElementById("stBright").textContent;
  });
}
if (!ready) { console.error("scene never became ready"); process.exit(1); }
log("scene ready");

// page-side director: dive profile + pointer drift + sonar/panel triggers
await page.evaluate(() => {
  window.__tracked = 0.04; window.__sonarDone = false; window.__panelDone = false;
  window.__director = (i) => {
    const t = i / 24;
    const ss = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
    let target;
    if (t < 2.5) target = 0.04;
    else if (t < 16.5) target = 0.04 + 0.89 * ss((t - 2.5) / 14);
    else if (t < 18) target = 0.93 - 0.03 * ss((t - 16.5) / 1.5);
    else target = 0.90;
    const delta = target - window.__tracked;
    if (Math.abs(delta) > 1e-7) {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: delta / 0.00042 }));
      window.__tracked = target;
    }
    window.dispatchEvent(new PointerEvent("pointermove", {
      clientX: 640 + 115 * Math.sin(t * 0.22), clientY: 360 + 36 * Math.sin(t * 0.17 + 1.3),
    }));
    if (!window.__sonarDone && t >= 18) { window.__sonarDone = true; document.getElementById("sonarBtn").click(); }
    if (!window.__panelDone && t >= 24) {
      window.__panelDone = true;
      const r = document.querySelector("#contactsBody .row"); if (r) r.click();
    }
  };
});

// warm-up: settle camera at the surface (not captured)
for (let k = 0; k < 36; k++) await page.evaluate(() => window.__stepFrame());
log("warm-up done, capturing", TOTAL, "frames");

let errors = 0;
for (let i = 0; i < TOTAL; i++) {
  try {
    await page.evaluate((idx) => { window.__director(idx); window.__stepFrame(); }, i);
    const buf = await page.screenshot({ type: "jpeg", quality: 88 });
    fs.writeFileSync(`${FRAMES}/f${String(i).padStart(5, "0")}.jpg`, buf);
  } catch (e) { errors++; log("frame", i, "error:", String(e).slice(0, 160)); }
  if (i % 60 === 59) log("captured", i + 1, "/", TOTAL);
}
log("capture done, errors:", errors, "page err:", await page.evaluate(() => window.__lastErr || null));
await browser.close();
console.log("TEASER CAPTURE COMPLETE");
