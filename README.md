# Cricket team compare

Dashboard comparing Alphington United (U12C Sunday, Eastern Cricket Association, Summer 2026/27) with each opponent and with the whole competition.

- `index.html` – the dashboard (plain HTML + JS, no build step)
- `data.json` – season batting data, refreshed weekly by a scheduled task that reads PlayHQ in a browser
- `scripts/build-data.js` – the code that builds `data.json`; run in a browser tab open on www.playhq.com

The PlayHQ API used here is the unofficial one behind playhq.com, so it may change without notice. If an official PlayHQ API key is obtained, the build can move to a Vercel function instead. Players are shown as first name and surname initial only.
