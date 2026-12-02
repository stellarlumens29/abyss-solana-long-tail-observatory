// Phase-3 QA screenshots: help overlay, time machine, expedition journal, report poster.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const OUT = process.env.QA_OUT || "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const tagIds = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 2).map((c) => c.id);
console.log("tagging:", tagIds.join(", "));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--window-size=1440,900"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await page.evaluateOnNewDocument((ids) => {
  try { localStorage.setItem("abyss_tagged", JSON.stringify(ids)); } catch { /* set again after load */ }
}, tagIds);

// 1) first visit — Gekko's help overlay auto-opens
await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await sleep(6000);
await page.screenshot({ path: `${OUT}/abyss-phase3-help.png` });
console.log("help shot done");

// close help, open journal (tags were seeded before app boot)
await page.evaluate(() => { document.getElementById("helpGo").click(); });
await sleep(800);
await page.click("#journalBtn");
await sleep(1200);
await page.screenshot({ path: `${OUT}/abyss-phase3-journal.png` });
console.log("journal shot done");
await page.click("#journalClose");

// 2) time machine — drag slider back 3 days and dive deep
await page.evaluate(() => {
  const s = document.getElementById("tmSlider");
  s.value = Math.max(0, +s.max - 3);
  s.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.mouse.move(720, 450);
for (let i = 0; i < 10; i++) { await page.mouse.wheel({ deltaY: 600 }); await sleep(120); }
await sleep(3500);
await page.screenshot({ path: `${OUT}/abyss-phase3-timemachine.png` });
console.log("timemachine shot done");

// 3) report poster
await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 60000 });
await sleep(1200);
await page.screenshot({ path: `${OUT}/abyss-phase3-report.png`, fullPage: true });
console.log("report shot done");

await browser.close();
console.log("QA shots complete");
