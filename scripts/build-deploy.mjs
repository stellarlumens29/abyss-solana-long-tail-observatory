// Builds the Cloudflare deploy bundle into .deploy/ (gitignored).
// Injects the CoinGecko key from .env into the worker copy — the generated
// file is server-side only and is NEVER committed or served to clients.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
const key = env.COINGECKO_API_KEY;
if (!key) { console.error("COINGECKO_API_KEY missing from .env"); process.exit(1); }
const src = fs.readFileSync(path.join(ROOT, "worker", "worker.js"), "utf8");
if (!src.includes("__CG_KEY__")) { console.error("placeholder not found in worker source"); process.exit(1); }
const out = src.replace("__CG_KEY__", key);
const dir = path.join(ROOT, ".deploy");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "worker.js"), out);
fs.writeFileSync(path.join(dir, "wrangler.jsonc"), JSON.stringify({
  name: "abyss-observatory",
  main: "worker.js",
  compatibility_date: "2025-06-01",
  assets: { directory: "../public" },
}, null, 2));
console.log("deploy bundle written to .deploy/ (worker.js with key injected, wrangler.jsonc)");
