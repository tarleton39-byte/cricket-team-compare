# Cricket team compare

Dashboard comparing Alphington United (U12C Sunday, Eastern Cricket Association, Summer 2026/27) with each opponent and with the whole competition.

- `index.html` – the dashboard (plain HTML + JS, no build step)
- `data.json` – season batting data, refreshed weekly by a scheduled task that reads PlayHQ in a browser
- `players.json` – our players' season totals (batting and bowling) from the Alphington season tracker sheet, names as first name and initial. Update it when the sheet changes; it drives the "Player vs league average" section.
- `scripts/build-data.js` – the code that builds `data.json`; run in a browser tab open on www.playhq.com

The PlayHQ API used here is the unofficial one behind playhq.com, so it may change without notice. `data.json` also carries `league` (pooled league averages for batters with 4+ innings and bowlers with 6+ overs). If an official PlayHQ API key is obtained, the build can move to a Vercel function instead. Players are shown as first name and surname initial only.
