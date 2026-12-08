# ABYSS — Solana Long Tail Observatory

An entry for the CoinGecko API × Superteam **“Long Tail: Analytics, Data & Media”**
hackathon (1–15 December 2026).

**▶ Live app: <https://abyss-observatory.corner-grin.workers.dev>**
(temporary Cloudflare deployment — see *Deployment* below; each redeploy mints a fresh workers.dev URL, so update this link after any redeploy)
**Demo video:** in the submission package (`abyss-demo-video.mp4`, ~1 minute).
**User guide (Bahasa Indonesia):** `cara-pakai-abyss.md` in the submission package,
plus an in-app **? HOW TO USE** panel narrated by Gekko.

## The concept

Every other entry is a dashboard. ABYSS is a place.

Solana's long tail — the hundreds of tokens ranked below the surface that nobody
watches — is drawn as a living deep-sea ocean. Each token is a bioluminescent
creature living at a depth set by its market-cap rank:

- **Body size** = market cap
- **Glow brightness** = 24h volume anomaly versus the token's own 7-day baseline
- **Swim speed** = price momentum
- **Colour** = 24h price direction (abyss green up, warning red down)

### Features

- **Sonar Ping** — one button sweeps the ocean and calls out the creatures
  lighting up in the dark: tokens whose volume just woke up, each with an
  anomaly score and a plain-language reason.
- **Evolution** — tokens whose volume sustains or rises across 7 days grow fins
  and tentacles and richer glow; fading tokens dim, sink, and end as fossils.
- **The Trench** — the ocean floor holds the walking dead: still-listed tokens
  with near-zero volume, drawn as fossils.
- **Strict data panel** — click any creature for price, 24h / 7d change,
  volume, market cap, rank, a 7-day sparkline chart, and the anomaly score
  with its reasons. The wonder is the interface; the numbers are real.
- **The guides** — **Gekko**, CoinGecko's official mascot (playful, geeky,
  dependable, serious about data), is the observatory guide and narrator.
  **Rex**, GeckoTerminal's official mascot (analytical, sharp, hunts the next
  alpha), takes over when a Sonar Ping catches a volume anomaly. They appear
  as named narrator roles; no mascot artwork is redrawn or altered (see
  Attribution & brand compliance below). An earlier original diving-gecko
  key art was retired from the app and kept only as concept/poster art.

### Phase 2 — the 2.5D rebuild (done)

The ocean is now a real Three.js (WebGL) scene with a true depth axis —
no flat shapes anywhere:

- **You dive.** Scroll, drag, or arrow-key from the Sunlight Zone to the
  Trench; a depth meter (0–3,900 m) and zone bands track the descent while
  fog thickens, sunlight dies, and the water goes black.
- **Parallax everywhere.** Foreground rocks and coral slide past the camera,
  creatures swim the midground, distant fish silhouettes drift in the haze,
  and marine snow falls at three depths and three speeds. Light rays exist
  only near the surface. The camera sways toward your pointer when idle.
- **Creatures are built, not drawn.** Layered 3D bodies with a lit belly
  light-organ, glow spots that multiply as they evolve, translucent fins
  that flap, tails that undulate at momentum speed, and — at evolution
  stages 2–3 — animated tentacles with glowing tips. Dying creatures
  flicker, dim, and sink; the Trench floor is littered with bone fossils
  (ribcages, spines, skulls) that are clickable like any creature.
- **Sonar in 3D.** The ping is an expanding wireframe sphere from the
  camera; creatures flash and show their symbol as the wavefront passes.
- Three.js is vendored locally (`public/vendor/`, v0.187.0) — no CDN
  dependency. Geometries are shared, labels and pick-proxies render only
  when needed, and the pixel ratio is capped for smooth frame rates.

### Phase 3 — the finished product (done)

- **Fossil Time Machine** — a day slider (7 days ago → today) replays every
  creature's glow, anomaly score, price and dying state for past days. The
  self-hosted server persists a **real snapshot once per day**
  (`data/snapshots/`, served by `GET /api/history`); days without a stored
  snapshot are **backfilled** from each creature's real 7-day CoinGecko
  price/volume series, and the UI labels every day honestly as
  `SNAPSHOT` or `BACKFILL` — never pretending a reconstruction is a recording.
- **Expedition Journal** — tag any creature from its data panel
  (localStorage, no account) and Gekko auto-writes its field notes from the
  real numbers: price and weekly change, volume trend vs its own baseline
  (e.g. “from 0.43x to 2.69x”), evolution stage, sinking warnings, and pool
  liquidity.
- **Daily Deep-Dive Report** — `GET /report` renders a shareable poster from
  live data (brightest creature, Rex's top-5 sonar board, newest fossil) and
  `GET /report.svg` serves the same poster as a downloadable SVG image. The
  official CoinGecko attribution sits **on the poster itself**.
- **GeckoTerminal liquidity** — enriched creatures carry their top Solana
  pool (name, DEX, liquidity, 24h pool volume) from CoinGecko's on-chain
  (GeckoTerminal) endpoints, shown in the data panel with the required
  “On-chain data provided by GeckoTerminal” text + official GT lockup.
- **Gekko's help** — a first-visit guided intro (**? HOW TO USE**) explains
  diving, the depth meter and zones, how to read a creature, sonar, tagging,
  the time machine, and the report — in plain steps.
- **Death Watch** — one sharp public question: which creature dies next?
  `GET /api/deathwatch` ranks the top 10 creatures by a death risk score
  (0–100) computed from live numbers only: volume collapse vs the token's
  own 7-day baseline, consecutive fading days, weekly price fall, and thin
  pool liquidity. Every row carries a plain-language reason built from its
  real numbers, and rows without a sampled 7-day history are labelled an
  early warning, never a verdict. No login, no wallet, no account — any
  visitor can open it from the toolbar. Clicking a row opens that creature's
  data panel, which also shows its Death Watch risk.
- **Deployment** — see below. The public URL runs a Cloudflare Worker
  edition (`worker/worker.js`) with identical UI and logic; enrichment is
  lighter there (top candidates only) because of free-tier per-request
  fetch budgets, and its data note says so.

## Data — CoinGecko API usage

All calls are made **server-side** (`server.js`); the API key never reaches
the browser.

| Endpoint | Use |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=24h,7d` | the creature population: price, volume, market cap, rank, sparklines |
| `GET /coins/{id}/market_chart?days=7` | each promising creature's own volume history → anomaly vs its own baseline, evolution stage, dying detection, backfill series |
| `GET /coins/{id}` (platforms only) | the token's Solana contract address for pool lookup |
| `GET /onchain/networks/solana/tokens/{address}/pools` | GeckoTerminal pool data: top pool by liquidity, DEX, reserve, 24h pool volume |

Responses are cached on disk (`.cache/`, 10 min for markets, 12 h for history)
to respect rate limits. Anomaly scoring: with history, the score is centred on
the log-ratio of the latest day's volume to the token's own baseline; without a
sampled history it falls back to volume/market-cap relative to the long-tail
median, and the panel says so honestly.

If the live API is unreachable the server serves **clearly-labeled sample
data** (badge in the header) so the experience can still be reviewed — it
never pretends sample numbers are real.

## Attribution & brand compliance

ABYSS follows CoinGecko's official
[Attribution Guide](https://brand.coingecko.com/resources/attribution-guide)
and API Terms:

- The header carries a prominent **“Powered by” + official CoinGecko API
  lockup** (the unaltered SVG from the official
  [Brand Kit](https://brand.coingecko.com/resources/brand-kit), `CG-GT
  Logos.zip`), hyperlinked to <https://www.coingecko.com/en/api> with the
  guide's optional UTM (`utm_source=abyss&utm_medium=referral`). The lockup
  is used byte-for-byte unaltered, on a light chip as designed — never
  recoloured, redrawn, or obscured.
- The data panel, close to the data set, credits **“Price data by
  CoinGecko”** with a link.
- GeckoTerminal on-chain/pool data in the creature panel carries
  “On-chain data provided by GeckoTerminal” plus the official GT lockup,
  per the same guide; the Daily Deep-Dive poster carries both attributions
  on the poster itself.
- Nothing in ABYSS suggests endorsement or sponsorship: ABYSS is an
  independent hackathon project, **not endorsed or sponsored by CoinGecko**,
  and the app says so in the data panel.
- The official brand kit contains logos only — no Gekko/Rex mascot artwork
  was publicly downloadable from the brand site — so the mascots appear as
  named narrator personas only, with no redrawn or costumed imitations.

## Run it

```bash
# .env must contain:  COINGECKO_API_KEY=<your CoinGecko Pro API key>
# (Analyst plan key issued for the Long Tail hackathon; root URL is
#  https://pro-api.coingecko.com/api/v3 with header x-cg-pro-api-key)
node server.js          # zero dependencies, Node >= 18
# open http://localhost:4173
```

Health check: `GET /api/health` → `{ ok, keyInstalled }` (never the key).
Ocean data: `GET /api/ocean`. History: `GET /api/history`.
Death Watch: `GET /api/deathwatch` (top 10 closest to death, with reasons).
Daily poster: `GET /report` (HTML) and `GET /report.svg` (image).

## Deployment

The public URL is a **temporary Cloudflare Worker deployment**
(`wrangler deploy --temporary`, no account): it stays live for 60 minutes
unless the throwaway account is claimed — claiming it (one click on the
claim link by the project owner) makes it permanent. Everything needed to
redeploy is in the repo:

```bash
node scripts/build-deploy.mjs   # injects the key from .env into .deploy/ (gitignored, never committed)
cd .deploy && npx wrangler@latest deploy --temporary
# note: on some networks Node needs NODE_OPTIONS=--dns-result-order=ipv4first for wrangler's fetch
```

The Worker serves `public/` as static assets and runs the same data logic
server-side; the key exists only inside the deployed Worker bundle and the
local `.env` — verified absent from the page source, all JS, and every API
response on the public URL. The self-hosted `server.js` edition is the
full-fidelity version (36 history-enriched creatures, 35 with pool data,
real daily snapshots).
