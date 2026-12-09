// Probe: validate virtual-clock stepping + synthetic wheel control of ABYSS.
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import crypto from "node:crypto";

const BASE = "http://localhost:4173";
const hash = (b) => crypto.createHash("md5").update(b).digest("hex").slice(0, 10);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  protocolTimeout: 300000,
  args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--window-size=1280,720"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 300)));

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
const helpOpen = await page.evaluate(() => document.getElementById("help").classList.contains("open"));
console.log("help overlay open after load:", helpOpen);
if (helpOpen) await page.evaluate(() => document.getElementById("helpGo").click());

// wait for scene ready (loading overlay hidden), stepping the clock meanwhile
let ready = false;
for (let k = 0; k < 300 && !ready; k++) {
  await page.evaluate(() => window.__stepFrame());
  ready = await page.evaluate(() => {
    const l = document.getElementById("loading");
    return l && l.style.display === "none" && !!document.getElementById("stBright").textContent;
  });
}
console.log("scene ready:", ready);
if (!ready) { await browser.close(); process.exit(1); }

// warm-up steps
for (let k = 0; k < 36; k++) await page.evaluate(() => window.__stepFrame());
const shotA = await page.screenshot({ type: "jpeg", quality: 85 });
fs.writeFileSync("/tmp/probe-a.jpg", shotA);
console.log("shotA", shotA.length, hash(shotA), "vtNow:", await page.evaluate(() => window.__vtNow), "err:", await page.evaluate(() => window.__lastErr || null));

// dive: wheel delta total +1400 -> targetDive +0.588, spread over 48 steps
const t0 = Date.now();
for (let k = 0; k < 48; k++) {
  await page.evaluate(() => {
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: 1400 / 48 }));
    window.__stepFrame();
  });
}
const shotB = await page.screenshot({ type: "jpeg", quality: 85 });
fs.writeFileSync("/tmp/probe-b.jpg", shotB);
console.log("shotB", shotB.length, hash(shotB), "48 steps took ms:", Date.now() - t0);
console.log("depth label now:", await page.evaluate(() => document.getElementById("depthM").textContent + " / " + document.getElementById("depthZone").textContent));
await browser.close();
console.log("PROBE DONE");
