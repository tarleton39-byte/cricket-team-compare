// Live season data for the dashboard, built from PlayHQ's public website API.
// Unofficial: this is the same API the PlayHQ website uses, so it can change without notice.
// Vercel caches the response (see Cache-Control below), so PlayHQ is hit at most a few times a day.

const GRADE_ID = "de8b3292"; // U12C Sunday, Eastern Cricket Association, Summer 2026/27
const US = "Alphington United U12 - Sunday";
const ENDPOINT = "https://api.playhq.com/graphql";

async function gql(query, variables) {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", tenant: "cricket-australia" },
    body: JSON.stringify({ query, variables }),
  });
  if (!r.ok) throw new Error("PlayHQ " + r.status);
  const j = await r.json();
  if (j.errors) throw new Error(j.errors.map((e) => e.message).join("; "));
  return j.data;
}

const Q_GRADE = `query($gradeID: ID!) { discoverGrade(gradeID: $gradeID) {
  name season { name } rounds { id number current }
  ladder { standings { team { name } } } } }`;
const Q_ROUND = `query($roundID: ID!) { discoverFixtureByRound(roundID: $roundID) { games { id status { value } } } }`;
const TEAM = "{ ... on DiscoverTeam { id name } ... on ProvisionalTeam { name } }";
const PLAYER = `player {
  ... on DiscoverParticipant { id profile { firstName lastName } }
  ... on DiscoverParticipantFillInPlayer { id profile { firstName lastName } }
  ... on DiscoverGamePermitFillInPlayer { id profile { firstName lastName } }
  ... on DiscoverAnonymousParticipant { id }
  ... on DiscoverRegularFillInPlayer { id } }`;
const PLAYERS = `players { ${PLAYER} periodStatistics { period { value } status statistics { count type { value } } } }`;
const Q_GAME = `query($id: ID!) { discoverGame(gameID: $id) { id status { value } home ${TEAM} away ${TEAM}
  statistics { home { ${PLAYERS} } away { ${PLAYERS} }
    shared { period { value } dismissalType players { playerID role } } } } }`;

const DISMISSAL = { BOWLED: "bowled", CAUGHT: "caught", CAUGHT_AND_BOWLED: "caught", RUN_OUT: "runout",
  LEG_BEFORE_WICKET: "lbw", STUMPED: "stumped", HIT_WICKET: "hitwicket" };

const shortName = (p) => {
  const first = (p.firstName || "").trim(), last = (p.lastName || "").trim();
  if (!first) return null;
  const f = first[0].toUpperCase() + first.slice(1).toLowerCase();
  return last ? `${f} ${last[0].toUpperCase()}.` : f;
};

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

async function build() {
  const grade = (await gql(Q_GRADE, { gradeID: GRADE_ID })).discoverGrade;
  const current = Math.max(...grade.rounds.filter((r) => r.current).map((r) => r.number), 0);
  const rounds = grade.rounds.filter((r) => r.number && r.number <= current);
  const fixtures = await pool(rounds, 4, (r) => gql(Q_ROUND, { roundID: r.id }));
  const gameIds = fixtures.flatMap((f) => f.discoverFixtureByRound.games)
    .filter((g) => g.status && g.status.value !== "UPCOMING" && g.status.value !== "SCHEDULED").map((g) => g.id);
  const games = await pool(gameIds, 6, (id) => gql(Q_GAME, { id }).then((d) => d.discoverGame).catch(() => null));

  const teams = {}, players = {};
  for (const g of games) {
    if (!g || !g.statistics) continue;
    const how = {}; // `${period}|${playerId}` -> dismissal
    for (const s of g.statistics.shared || []) {
      const bat = (s.players || []).find((p) => p.role === "BATTING");
      if (bat && s.dismissalType) how[`${s.period && s.period.value}|${bat.playerID}`] = DISMISSAL[s.dismissalType] || "other";
    }
    for (const side of ["home", "away"]) {
      const team = g[side] && g[side].name; if (!team) continue;
      const innings = {};
      for (const pl of g.statistics[side].players || []) {
        const id = pl.player && pl.player.id;
        for (const ps of pl.periodStatistics || []) {
          const stat = Object.fromEntries((ps.statistics || []).map((x) => [x.type.value, x.count]));
          const runs = stat.TOTAL_RUNS || 0, balls = stat.BALLS_FACED || 0;
          if (ps.status === "DID_NOT_BAT" || (!ps.status && !runs && !balls)) continue;
          const period = ps.period && ps.period.value;
          const out = ps.status === "OUT";
          const mode = out ? (how[`${period}|${id}`] || "other") : null;
          (innings[period] = innings[period] || []).push({ id, name: pl.player && pl.player.profile ? shortName(pl.player.profile) : null, runs, balls, out, mode });
        }
      }
      for (const rows of Object.values(innings)) {
        const T = teams[team] || (teams[team] = { i: 0, r: 0, b: 0, o: 0, m: {} });
        T.i++;
        for (const x of rows) {
          T.r += x.runs; T.b += x.balls;
          if (x.out) { T.o++; T.m[x.mode] = (T.m[x.mode] || 0) + 1; }
          if (!x.name || !x.id) continue; // hidden or fill-in players count for the team only
          const key = team + "|" + x.id;
          const P = players[key] || (players[key] = { n: x.name, t: team, i: 0, r: 0, b: 0, o: 0, m: {} });
          P.i++; P.r += x.runs; P.b += x.balls;
          if (x.out) { P.o++; P.m[x.mode] = (P.m[x.mode] || 0) + 1; }
        }
      }
    }
  }
  const row = (P) => [P.n, P.i, P.r, P.o ? +(P.r / P.o).toFixed(1) : null, P.b ? +(100 * P.r / P.b).toFixed(1) : null,
    Object.entries(P.m).sort((a, b) => b[1] - a[1])[0]?.[0] || "—"];
  const all = Object.values(players).sort((a, b) => b.r - a.r);
  const top = {};
  for (const t of Object.keys(teams)) top[t] = all.filter((p) => p.t === t).slice(0, 6).map(row);
  const standings = (grade.ladder && grade.ladder[0] && grade.ladder[0].standings) || [];
  const ladder = Object.fromEntries(standings.map((s, i) => [s.team.name, i + 1]));
  return {
    updated: new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Melbourne" }),
    rounds: current > 1 ? `1–${current}` : String(current),
    grade: `${grade.name} · Eastern Cricket Association · ${grade.season ? grade.season.name : ""}`,
    us: US, ladder, teams, top,
    compTop: all.slice(0, 6).map((P) => { const r = row(P); return [r[0], P.t, ...r.slice(1)]; }),
    games: games.filter(Boolean).length,
  };
}

module.exports = async (req, res) => {
  try {
    const data = await build();
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    res.status(200).json(data);
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    res.status(502).json({ error: String(e.message || e) });
  }
};
module.exports.build = build;
