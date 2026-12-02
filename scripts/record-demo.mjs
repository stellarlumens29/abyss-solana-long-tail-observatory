// Records the ABYSS demo video via CDP screencast (frames pushed by the browser)
// + ffmpeg assembly. Tour: Gekko help intro -> dive surface to trench -> sonar ping
// (Rex contacts) -> creature data panel -> expedition journal -> fossil time machine
// -> deep-dive report.
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import { execSync } from "node:child_process";

const BASE = process.env.ABYSS_URL || "http://localhost:4173";
const FRAMES = "/tmp/abyss-frames";
const OUT = process.env.VIDEO_OUT || "/home/hatch/workspace/goals/abyss-coingecko-long-tail-hackathon-build/files/abyss-demo-video.mp4";
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ocean = await (await fetch(`${BASE}/api/ocean`)).json();
const tagIds = [...ocean.creatures].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 2).map((c) => c.id);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome",
  headless: "new",
  protocolTimeout: 600000,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--window-size=1280,720"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.evaluateOnNewDocument((ids) => { try { localStorage.setItem("abyss_tagged", JSON.stringify(ids)); } catch { /* noop */ } }, tagIds);

const client = await page.createCDPSession();
let n = 0;
await client.send("Page.enable");
client.on("Page.screencastFrame", ({ data, sessionId }) => {
  fs.writeFileSync(`${FRAMES}/f${String(n++).padStart(5, "0")}.jpg`, Buffer.from(data, "base64"));
  client.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
});
await client.send("Page.startScreencast", { format: "jpeg", quality: 62, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });

await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 120000 });
await sleep(7000); // help overlay intro
await page.evaluate(() => document.getElementById("helpGo").click());
await sleep(2500); // surface
await page.mouse.move(640, 360);
for (let i = 0; i < 26; i++) { await page.mouse.wheel({ deltaY: 500 }); await sleep(420); }
await sleep(3000); // trench + fossils
for (let i = 0; i < 8; i++) { await page.mouse.wheel({ deltaY: -500 }); await sleep(250); }
await page.evaluate(() => document.getElementById("sonarBtn").click());
await sleep(6000); // Rex contacts fill
await page.evaluate(() => { const r = document.querySelector("#contactsBody .row"); if (r) r.click(); });
await sleep(7000); // data panel incl. pool
await page.evaluate(() => document.getElementById("panelClose").click());
await sleep(800);
await page.evaluate(() => document.getElementById("journalBtn").click());
await sleep(6000);
await page.evaluate(() => document.getElementById("journalClose").click());
await sleep(800);
await page.evaluate(() => { const s = document.getElementById("tmSlider"); s.value = Math.max(0, +s.max - 3); s.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(5000);
await page.evaluate(() => { const s = document.getElementById("tmSlider"); s.value = +s.max; s.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(3000);
await page.goto(BASE + "/report", { waitUntil: "networkidle2", timeout: 60000 });
await sleep(6000);

await client.send("Page.stopScreencast").catch(() => {});
await browser.close();
console.log(`captured ${n} frames`);
if (n < 30) { console.error("too few frames"); process.exit(1); }
execSync(`ffmpeg -y -framerate 6 -i ${FRAMES}/f%05d.jpg -c:v libx264 -pix_fmt yuv420p -vf "scale=1280:720" -movflags +faststart "${OUT}"`, { stdio: "inherit" });
console.log("video written:", OUT);
