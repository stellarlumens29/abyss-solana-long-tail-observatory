// Headless QA for Death Watch: open the app, open the panel, click row 1,
// screenshot panel + data panel. Saves into the goal hidden_files dir.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const OUT = "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/hidden_files";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--window-size=1440,900"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await sleep(5000);
// close the auto opened help overlay
await page.evaluate(() => { document.getElementById("helpGo").click(); });
await sleep(500);
// open Death Watch
await page.click("#deathBtn");
await sleep(2500);
const panelText = await page.evaluate(() => document.getElementById("dwBody").innerText);
console.log("PANEL TEXT:\n" + panelText);
console.log("FOOT:\n" + await page.evaluate(() => document.getElementById("dwFoot").innerText));
await page.screenshot({ path: `${OUT}/abyss-deathwatch-panel.png` });
console.log("panel shot done");
// click the first row -> data panel should open with a Death Watch line
await page.evaluate(() => { document.querySelector("#dwBody .dwRow").click(); });
await sleep(1500);
const pDeath = await page.evaluate(() => document.getElementById("pDeath").innerText);
const pSym = await page.evaluate(() => document.getElementById("pSym").innerText);
console.log("DATA PANEL:", pSym, "| death line:", pDeath);
await page.screenshot({ path: `${OUT}/abyss-deathwatch-datapanel.png` });
console.log("datapanel shot done");
await browser.close();
console.log("QA complete");
