# Asset History standalone page

Builds the Asset History component (`src/lib/AssetHistory/`) as a single self-contained page
(`page.html` + `app.js` + `league-data.json`) that can be hosted anywhere, for example as a
claude.ai artifact. The league site uses the same component through `src/routes/history`.

## Pieces

| File | What it does |
|---|---|
| `src/lib/utils/helperFunctions/assetHistoryBuilder.js` | Walks the Sleeper league chain and builds every asset (players, picks), event and transaction. Optional `options.legacy` merges pre-Sleeper records. |
| `src/lib/utils/helperFunctions/assetRankings.js` | Scores every season with the league's settings, points above replacement, draft steals, pickups, weekly lineup points. |
| `src/lib/utils/helperFunctions/teamHistory.js` | Team pages (the Teams tab): records, head-to-head, best and worst trades, pickups and drops, game records, franchise scorers, streaks and luck. Pre-Sleeper season totals and titles come from `legacy.standings` and `legacy.champions`. |
| `src/lib/utils/helperFunctions/assetTree.js` | Trade trees: forward (`buildTradeGraph`), backward (`buildAcquisitionGraph`), layout (`layoutTradeGraph`). |
| `data.mjs` | Runs the builders against the live API and writes `league-data.json`. |
| `vite.config.mjs`, `entry.js`, `env-shim.js` | Bundle the Svelte component into `app.js`. |
| `page.html` | Page shell: colour tokens (light and dark), loads `app.js`, fetches `league-data.json`. |

## Rebuild

From the repo root, after `npm install`:

```
node tools/asset-history-page/data.mjs tools/asset-history-page/dist/league-data.json [path/to/legacy.json]
npx vite build --config tools/asset-history-page/vite.config.mjs
cp tools/asset-history-page/page.html tools/asset-history-page/dist/index.html
```

Publish `dist/index.html` with `app.js` and `league-data.json` beside it.

The pre-Sleeper records (`legacy.json`) are league data and are kept out of this public repo.
Without it the page covers the Sleeper seasons only (and the Teams tab has no 2018-2021 records or titles).
