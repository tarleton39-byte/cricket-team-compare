# Cricket team compare

Dashboard comparing Alphington United (U12C Sunday, Eastern Cricket Association, Summer 2026/27) with each opponent and with the whole competition.

- `index.html` – the dashboard (plain HTML + JS, no build step)
- `api/data.js` – Vercel function that builds the season stats live from PlayHQ's website API. Vercel caches the result for 6 hours, so new rounds appear on their own and PlayHQ is only asked a few times a day.
- `data.json` – saved snapshot (rounds 1–10, 21 Dec 2026), used if the live API fails.

The PlayHQ API used here is the unofficial one behind playhq.com, so it may change without notice. Players are shown as first name and surname initial only.
