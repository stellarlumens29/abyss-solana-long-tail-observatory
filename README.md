# ABYSS — Solana Long Tail Observatory

An entry for the CoinGecko API × Superteam **“Long Tail: Analytics, Data & Media”**
hackathon (1–15 December 2026).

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

### Phase 3 (planned)

Fossil Time Machine (day slider replaying historical CoinGecko data),
Expedition tagging with an auto-written journal, the Daily Deep-Dive Report
(shareable poster: brightest creature + newest fossil), GeckoTerminal
pool/liquidity per creature, public deployment, public GitHub, and the
≤3-minute demo video.

## Data — CoinGecko API usage

All calls are made **server-side** (`server.js`); the API key never reaches
the browser.

| Endpoint | Use |
|---|---|
| `GET /coins/markets?category=solana-ecosystem&sparkline=true&price_change_percentage=24h,7d` | the creature population: price, volume, market cap, rank, sparklines |
| `GET /coins/{id}/market_chart?days=7` | each promising creature's own volume history → anomaly vs its own baseline, evolution stage, dying detection |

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
- GeckoTerminal on-chain/pool data, when shown in phase 2, will carry
  “On-chain data provided by GeckoTerminal” plus the official GT lockup,
  per the same guide.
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
Ocean data: `GET /api/ocean`.
