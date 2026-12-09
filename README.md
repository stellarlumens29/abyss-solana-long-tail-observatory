# ABYSS — Solana Long Tail Observatory

An entry for the CoinGecko API × Superteam **“Long Tail: Analytics, Data & Media”**
hackathon (1–15 December 2026).

**▶ Live app: <https://abyss-observatory.lead-chrysanthemum-7b6.workers.dev>**
(permanent Cloudflare Worker deployment, claimed 9 Dec 2026 — see *Deployment* below)
**Demo video (150 s):** posted on X as the build-in-public quote of the
@coingecko_api announcement, and on YouTube (unlisted) — rebuilt 9 Dec
2026 with the Screener plus all 8 new features, see *Demo video* below.
**User guide (Bahasa Indonesia):** `cara-pakai-abyss.md` in the submission package,
plus an in-app **? HOW TO USE** panel narrated by Gekko.

Built entirely during the hackathon: every line of ABYSS was written
2–9 Dec 2026, inside the 1–15 Dec window. Nothing predates the hackathon.

## Screenshots

![The ocean surface — creatures glowing at depth by market-cap rank](docs/screenshots/1-ocean-surface.png)
![Death Watch — the ten creatures closest to becoming fossils, ranked from live numbers](docs/screenshots/2-death-watch.png)
![Screener — cast a net and catch exactly the creatures you are hunting for](docs/screenshots/3-screener.png)
![Death Watch track record — past picks judged DIED / SURVIVED / STILL WATCHING from later real snapshots](docs/screenshots/4-track-record.png)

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
- **Screener** — cast a net over all 120 creatures + 24 fossils with
  filters (market cap, 24h volume, direction, volume anomaly, death risk,
  ocean zone, hide-dying) and ten sea-named presets (Dawn Stirring, The
  Last Flicker, Lanterns in the Dark, Minnows With Muscle, Bones in the
  Trench, Rising Tide, The Undertow, Whale Lane, Sunlit Giants, The Slow
  Sink). The catch lights up in 3D, the ranked catch list is shareable by
  URL, and Gekko narrates the result. Zero extra API calls.
- **Death Watch track record** — every day's top-10 death picks are
  persisted and later judged from real snapshots as DIED / SURVIVED /
  STILL WATCHING, with accuracy counted on called picks only.
- **Search, alarms, compare, share links** — search any creature or fossil
  and dive to it; set price/anomaly alarms that fire while the page is
  open; compare two creatures side by side with a plain-language verdict;
  copy a link to any creature or expedition and reopen the exact state.
- **New arrivals, Lite mode, ID/EN toggle** — first-seen dates from real
  snapshots only (honestly labelled); a performance Lite mode; full
  Indonesian/English interface toggle.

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

## How Solana is used

Solana is not a label on ABYSS — it is the entire population and the
on-chain truth behind every creature:

- **The population is Solana.** Every creature is a token from the
  `solana-ecosystem` category: the ocean is the Solana long tail itself
  (ranks ~100–1000+), and depth is set by each token's Solana market-cap
  rank.
- **On-chain pool data.** For each enriched creature the server resolves
  the token's Solana contract address (`GET /coins/{id}`, platforms) and
  pulls its live pools from CoinGecko's on-chain (GeckoTerminal) endpoints
  for the `solana` network (`GET /onchain/networks/solana/tokens/{address}/pools`):
  top pool by liquidity, DEX, reserve in USD, and 24h pool volume. That
  pool liquidity feeds the Death Watch risk score (thin pools raise the
  risk) and is shown in the data panel with GeckoTerminal attribution.
- **Death is a Solana fact.** A creature becomes a fossil when its Solana
  market volume collapses to near zero while it is still listed — the
  Trench is the graveyard of Solana long-tail tokens that lost their
  market, verified from real daily snapshots, not from a price feed alone.
- **No wallet, no transaction, no program** — ABYSS is a read-only
  observatory by design: it reads Solana on-chain data through CoinGecko's
  on-chain endpoints and shows it, it never asks a visitor to connect,
  sign, or pay.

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

The public URL is a **claimed, permanent Cloudflare Worker deployment**
(`wrangler deploy --temporary`, claimed 9 Dec 2026 by the project owner —
the claim makes the throwaway account permanent). Everything needed to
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

## Demo video

150 seconds, 24 fps, deterministic frame-stepped capture of the live app
(Screener with all 10 nets, Death Watch, search, alarms, compare, track
record, share links, new arrivals, lite mode, Indonesian/English toggle,
Sonar Ping with Rex, data panel, Expedition Journal, Fossil Time Machine,
Daily Deep Dive, end card with the live URL).

- X (build-in-public quote of the @coingecko_api announcement):
  <https://x.com/stellarlumens29/status/2130664433248805182> — caption
  v9 (292 words), live app URL, public repo URL, @coingecko_api +
  @Superteam tags, demo video attached and playing. Verified live 9 Dec
  2026 ~21:05 WIB. (X post still carries the earlier 84 s cut; the
  full 150 s cut is on YouTube.)
- YouTube (unlisted): <https://youtube.com/watch?v=TIh2ec3PNi0> —
  uploaded 10 Dec 2026, title and description verified live 10 Dec
  2026 ~05:24 WIB. Custom thumbnail
  `abyss-youtube-thumbnail-v3.png` (WHICH TOKEN DIES NEXT?) available
  in the submission package if the founder wants to set it.
