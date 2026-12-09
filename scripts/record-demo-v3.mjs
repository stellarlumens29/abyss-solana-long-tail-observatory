// ABYSS demo v3 (Death Watch edition): deterministic frame-stepped capture at
// exactly 24 fps (virtual clock, same locked method as record-teaser.mjs and
// record-demo-smooth2.mjs), with crash recovery. Timeline 2016 frames = 84 s:
// surface + Gekko help -> dive to trench -> sonar ping + Rex -> creature panel
// (with Death Watch risk line) -> Death Watch panel -> click a Death Watch row
// -> journal -> Fossil Time Machine -> Daily Deep Dive poster -> end card.
// Frames are captured one by one from the LOCAL server (full enrichment);
// the temporary Cloudflare URL is never used for recording.
// Display-only transforms applied at capture time (repo untouched):
// - watermark @stellarlumens29 bottom right on every frame
// - ISO dates (2026-12-09) rewritten to "9 Dec 2026" so no dash character
//   ever appears in on-screen text
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const FRAMES = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files/demo-v3-frames";
const TOTAL = 2016; // 84 s at 24 fps
const REPORT_START = 1656; // 69 s
const ENDCARD_START = 1872; // 78 s
const LIVE_URL = "https://abyss-observatory.giddy-trollius.workers.dev";
fs.mkdirSync(FRAMES, { recursive: true });
const t00 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t00) / 1000).toFixed(0)}s]`, ...a);
const framePath = (i) => `${FRAMES}/f${String(i).padStart(5, "0")}.jpg`;

let startFrame = 0;
while (fs.existsSync(framePath(startFrame))) startFrame++;
log("existing contiguous frames:", startFrame, "-> resuming at", startFrame);

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const tagIds = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 2).map((c) => c.id);
log("pre-tagged:", tagIds.join(", "));
const dw = await (await fetch(`${BASE}/api/deathwatch`)).json();
log("deathwatch top:", dw.top.slice(0, 3).map((r) => `${r.symbol} ${r.deathScore}`).join(", "));

const CHROME = process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome";
let browser = null, page = null, needsRelaunch = true;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Page-side helpers injected after every navigation: watermark + ISO-date rewrite.
const INJECT_HELPERS = `(() => {
  if (!document.getElementById('__wm')) {
    const w = document.createElement('div');
    w.id = '__wm';
    w.textContent = '@stellarlumens29';
    w.style.cssText = 'position:fixed;right:14px;bottom:12px;z-index:60;pointer-events:none;font:600 13px system-ui,sans-serif;color:rgba(255,255,255,.78);text-shadow:0 1px 6px rgba(0,0,0,.8);letter-spacing:.02em';
    document.body.appendChild(w);
    // keep the watermark clear of the creature data panel: when the panel is
    // open it covers the right edge, so dock the mark just left of it
    const dockWm = () => {
      const p = document.getElementById('panel');
      w.style.right = (p && p.classList.contains('open')) ? '390px' : '14px';
    };
    const p0 = document.getElementById('panel');
    if (p0) new MutationObserver(dockWm).observe(p0, { attributes:true, attributeFilter:['class'] });
    dockWm();
  }
  window.__nodash = () => {
    const MONTHS = ${JSON.stringify(MONTHS)};
    const re = /\\b(\\d{4})-(\\d{2})-(\\d{2})\\b/g;
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) {
          n.textContent = n.textContent.replace(re, (m, y, mo, d) => parseInt(d, 10) + ' ' + MONTHS[parseInt(mo, 10) - 1] + ' ' + y);
        } else if (n.nodeType === 1 && n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') walk(n);
      }
    };
    walk(document.body);
  };
})();`;

const ENDCARD_HTML = `
<div id="__endcard" style="position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:linear-gradient(180deg,#04263e,#01040a);color:#dff7ec;font-family:system-ui,sans-serif;text-align:center">
  <div style="font-size:64px;font-weight:800;letter-spacing:.35em;color:#fff">ABYSS</div>
  <div style="font-size:15px;letter-spacing:.3em;color:#8fb8a8">SOLANA LONG TAIL OBSERVATORY</div>
  <div style="font-size:19px;color:#00e887;font-weight:700">Now with Death Watch: which creature dies next</div>
  <div style="background:#f4fbf6;border-radius:10px;padding:10px 16px;display:inline-flex;align-items:center;gap:9px;color:#0d1217;font-weight:600;font-size:15px">Powered by <img src="/brand/coingecko-api-lockup.svg" alt="CoinGecko" height="22"></div>
  <div style="font-size:17px;color:#fff">${LIVE_URL}</div>
  <div style="font-size:13px;color:#8fb8a8">github.com/stellarlumens29/abyss-solana-long-tail-observatory</div>
  <div style="font-size:12.5px;color:#5f8577;max-width:560px;line-height:1.6">ABYSS is an independent hackathon project and is not endorsed or sponsored by CoinGecko</div>
</div>`;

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
  await page.evaluate(INJECT_HELPERS);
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
  // Pre-load Death Watch data so the sonar data panel already shows its risk line.
  await page.evaluate(() => { if (window.loadDeathWatch) loadDeathWatch(); });
  await page.evaluate(() => {
    window.__tracked = 0.04;
    window.__profile = (t) => {
      const ss = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
      if (t < 4) return 0.04;
      if (t < 20) return 0.04 + 0.89 * ss((t - 4) / 16);
      if (t < 22.5) return 0.93;
      if (t < 24) return 0.93 - 0.03 * ss((t - 22.5) / 1.5);
      return 0.90;
    };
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
    };
  });
}

// Node-side triggers: [frame, key, async fn]. Run in order; replayed on recovery.
const TRIGGERS = [
  [96, "help", async () => page.evaluate(() => document.getElementById("helpGo")?.click())],
  [540, "sonar", async () => page.evaluate(() => document.getElementById("sonarBtn")?.click())],
  [696, "panel", async () => page.evaluate(async () => {
    // Prefer a sonar contact that is also on Death Watch, so the data panel
    // shows its Death Watch risk line. Fall back to the first contact row.
    if (typeof deathMap !== "undefined" && deathMap.size === 0 && window.loadDeathWatch) await loadDeathWatch();
    const rows = [...document.querySelectorAll("#contactsBody .row")];
    const r = rows.find((el) => { try { return deathMap.has(el.dataset.id); } catch { return false; } }) || rows[0];
    if (r) r.click();
    return rows.length + " rows, picked " + (r ? r.dataset.id : "none");
  }).then((m) => log("sonar panel pick:", m))],
  [864, "panelClose", async () => page.evaluate(() => document.getElementById("panelClose")?.click())],
  [888, "death", async () => {
    await page.evaluate(() => document.getElementById("deathBtn")?.click());
    await page.waitForFunction(() => document.querySelectorAll("#dwBody .dwRow").length >= 3, { timeout: 30000 });
    log("death watch rows:", await page.evaluate(() => document.querySelectorAll("#dwBody .dwRow").length));
  }],
  [1176, "dwRow", async () => page.evaluate(() => { const r = document.querySelector("#dwBody .dwRow"); if (r) r.click(); })],
  [1344, "panelClose2", async () => page.evaluate(() => document.getElementById("panelClose")?.click())],
  [1368, "journal", async () => page.evaluate(() => document.getElementById("journalBtn")?.click())],
  [1512, "journalClose", async () => page.evaluate(() => document.getElementById("journalClose")?.click())],
  [1524, "tmBack", async () => page.evaluate(() => {
    const s = document.getElementById("tmSlider");
    s.value = Math.max(0, +s.max - 3); s.dispatchEvent(new Event("input", { bubbles: true }));
    window.__nodash();
  })],
  [1632, "tmToday", async () => page.evaluate(() => {
    const s = document.getElementById("tmSlider");
    s.value = +s.max; s.dispatchEvent(new Event("input", { bubbles: true }));
    window.__nodash();
  })],
  [1872, "endcard", async () => page.evaluate((html) => {
    if (!document.getElementById("__endcard")) document.body.insertAdjacentHTML("beforeend", html);
  }, ENDCARD_HTML)],
];

async function runTriggersUpTo(frame) {
  for (const [f, key, fn] of TRIGGERS) {
    if (f <= frame && !runTriggersUpTo.done.has(key)) {
      runTriggersUpTo.done.add(key);
      log("trigger", key, "at frame", f);
      await fn();
    }
  }
}
runTriggersUpTo.done = new Set();

async function reconstruct(idx) {
  if (idx <= 0) return;
  if (idx >= REPORT_START) {
    await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
    await page.evaluate(INJECT_HELPERS);
    await page.evaluate(() => window.__nodash());
    if (idx >= ENDCARD_START) await page.evaluate((html) => {
      if (!document.getElementById("__endcard")) document.body.insertAdjacentHTML("beforeend", html);
    }, ENDCARD_HTML);
    return;
  }
  await page.evaluate((i) => {
    const t = i / 24;
    const target = window.__profile(t);
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: (target - 0.04) / 0.00042 }));
    window.__tracked = target;
  }, idx);
  await runTriggersUpTo(idx);
  for (let k = 0; k < 60; k++) await page.evaluate((i) => { window.__director(i); window.__stepFrame(); }, idx);
  log("state reconstructed for frame", idx);
}

const fatal = (e) => /Target closed|detached|Session closed|Protocol error|Connection closed|Browser has disconnected/i.test(String(e));
async function recover(idx) {
  log("recovering at frame", idx);
  runTriggersUpTo.done = new Set(); // fresh page: every trigger must replay
  await launch();
  if (idx >= REPORT_START) {
    await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 120000 });
    await page.evaluate(INJECT_HELPERS);
    await page.evaluate(() => window.__nodash());
    if (idx >= ENDCARD_START) await page.evaluate((html) => {
      if (!document.getElementById("__endcard")) document.body.insertAdjacentHTML("beforeend", html);
    }, ENDCARD_HTML);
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
  await page.evaluate(INJECT_HELPERS);
  await page.evaluate(() => window.__nodash());
  if (startFrame >= ENDCARD_START) await page.evaluate((html) => {
    if (!document.getElementById("__endcard")) document.body.insertAdjacentHTML("beforeend", html);
  }, ENDCARD_HTML);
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
      await page.evaluate(INJECT_HELPERS);
      await page.evaluate(() => window.__nodash());
    } catch (e) { if (fatal(e)) { await recover(i); } else throw e; }
    reportScrollMax = null;
  }
  let attempts = 0;
  for (;;) {
    try {
      if (needsRelaunch) throw new Error("Target closed (disconnect flag)");
      if (i < REPORT_START) {
        await runTriggersUpTo(i);
        await page.evaluate((idx) => { window.__director(idx); window.__stepFrame(); }, i);
      } else {
        if (i === ENDCARD_START) await page.evaluate((html) => {
          if (!document.getElementById("__endcard")) document.body.insertAdjacentHTML("beforeend", html);
        }, ENDCARD_HTML);
        if (reportScrollMax === null) reportScrollMax = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - 720));
        const j = Math.min(i, ENDCARD_START - 1) - REPORT_START, n = ENDCARD_START - REPORT_START;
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
    const n = document.getElementById("pName"), s = document.getElementById("pSym"), d = document.getElementById("pDeath");
    return `${s ? s.textContent : "?"} ${n ? n.textContent : "?"} | death: ${d ? d.textContent.slice(0, 90) : "(none)"}`;
  })));
  if (i === 1200) log("dw rows:", await guarded(() => page.evaluate(() => document.querySelectorAll("#dwBody .dwRow").length)));
  if (i === 1400) log("journal entries:", await guarded(() => page.evaluate(() => document.querySelectorAll("#journalBody .entry").length)));
  if (i === 1560) log("time machine label:", await guarded(() => page.evaluate(() => document.getElementById("tmLabel").textContent.trim())));
  if (i % 120 === 119) log("captured", i + 1, "/", TOTAL);
}
log("capture done");
await browser.close().catch(() => {});
console.log("DEMO V3 CAPTURE COMPLETE");
