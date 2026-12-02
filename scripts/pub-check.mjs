import puppeteer from "puppeteer-core";
const BASE = "https://abyss-observatory.internal-stygimoloch.workers.dev";
const browser = await puppeteer.launch({ executablePath: "/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.50/chrome-linux64/chrome", headless: "new", protocolTimeout: 300000, args: ["--no-sandbox", "--use-angle=swiftshader", "--window-size=1280,720"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 180000 });
await new Promise(r => setTimeout(r, 9000));
const state = await page.evaluate(() => ({
  badge: document.getElementById("badge")?.textContent,
  creatures: document.getElementById("stCount")?.textContent,
  helpVisible: document.getElementById("help")?.classList.contains("open"),
}));
await page.evaluate(() => { document.getElementById("helpGo")?.click(); document.getElementById("sonarBtn").click(); });
await new Promise(r => setTimeout(r, 4000));
const contacts = await page.evaluate(() => document.querySelectorAll("#contactsBody .row").length);
console.log(JSON.stringify({ ...state, sonarContacts: contacts }));
await browser.close();
