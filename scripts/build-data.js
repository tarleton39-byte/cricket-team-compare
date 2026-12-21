// Builds data.json for the dashboard from PlayHQ.
// Run it in a browser tab that is open on www.playhq.com (it uses the same API the PlayHQ site uses there):
// paste the file into the console, then `copy(JSON.stringify(await build()))` and save the result as data.json.
// PlayHQ refuses these requests from servers, so this is not run on Vercel.

const GRADE_ID = "de8b3292"; // U12C Sunday, Eastern Cricket Association, Summer 2026/27
const US = "Alphington United U12 - Sunday";
const ENDPOINT = "https://api.playhq.com/graphql";
// PlayHQ credits a fill-in's runs to the wrong player in one game (Lennox's 16* in round 8 shows against Sebastian M.).
// These entries are set by hand from the team's own scorebook. The team totals are not affected.
const ADJUST_PLAYERS = {
  "Alphington United U12 - Sunday|Sebastian M.": { i: 4, r: 13, b: 51, o: 3 }, // 1, 4*, 6, 2
};
// Display names PlayHQ gets wrong for our own players (PlayHQ has their full first names).
const NAME_OVERRIDES = { "Aarav J.": "Rav J.", "Maximilian K.": "Max K.", "Sebastian M.": "(sub) Sebastian M.", "Savir jai B.": "(sub) Jai B." };
const ADD_PLAYERS = [
  { n: "(sub) Lennox", t: "Alphington United U12 - Sunday", i: 1, r: 16, b: 35, o: 0, m: {} }, // 16* off 35, round 8
];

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
  const gl = [];
  fixtures.forEach((f, i) => f.discoverFixtureByRound.games
    .filter((g) => g.status && g.status.value !== "UPCOMING" && g.status.value !== "SCHEDULED")
    .forEach((g) => gl.push({ id: g.id, round: rounds[i].number })));
  const games = await pool(gl, 3, (g) => gql(Q_GAME, { id: g.id }).then((d) => Object.assign(d.discoverGame, { round: g.round })).catch(() => null));
  const weeks = {}; // round -> team -> that team's batting innings {r runs, b balls, o outs}; drives the game-by-game chart
  const bowls = {}; // round -> team -> balls bowled and wides + no-balls conceded
  const pairs = {}; // round -> team -> opponent

  const teams = {}, players = {}, bowlers = {};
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
      let bowlBalls = 0, bowlExtras = 0;
      for (const pl of g.statistics[side].players || []) {
        const id = pl.player && pl.player.id;
        for (const ps of pl.periodStatistics || []) {
          const stat = Object.fromEntries((ps.statistics || []).map((x) => [x.type.value, x.count]));
          const runs = stat.TOTAL_RUNS || 0, balls = stat.BALLS_FACED || 0;
          if (stat.OVERS > 0 && pl.player && pl.player.profile) { // a bowling line: OVERS is written 4.2 for 4 overs 2 balls
            const nm = shortName(pl.player.profile);
            if (nm) {
              const k = team + "|" + nm, B = bowlers[k] || (bowlers[k] = { t: team, balls: 0, r: 0, w: 0, x: 0 });
              const ov = Math.trunc(stat.OVERS);
              B.balls += ov * 6 + Math.round((stat.OVERS - ov) * 10);
              B.r += stat.RUNS || 0; B.w += stat.WICKETS || 0; B.x += (stat.WIDES || 0) + (stat.NO_BALLS || 0);
            }
          }
          if (stat.OVERS > 0) { // our bowling: OVERS is written 4.2 for 4 overs 2 balls
            const ov0 = Math.trunc(stat.OVERS);
            bowlBalls += ov0 * 6 + Math.round((stat.OVERS - ov0) * 10);
            bowlExtras += (stat.WIDES || 0) + (stat.NO_BALLS || 0);
          }
          if (ps.status === "DID_NOT_BAT" || (!ps.status && !runs && !balls)) continue;
          const period = ps.period && ps.period.value;
          const out = ps.status === "OUT";
          const mode = out ? (how[`${period}|${id}`] || "other") : null;
          (innings[period] = innings[period] || []).push({ id, name: pl.player && pl.player.profile ? shortName(pl.player.profile) : null, runs, balls, out, mode });
        }
      }
      if (bowlBalls > 0) { bowls[g.round] = bowls[g.round] || {}; bowls[g.round][team] = { b: bowlBalls, x: bowlExtras }; }
      const other = g[side === "home" ? "away" : "home"];
      for (const rows of Object.values(innings)) {
        if (rows.some((x) => x.balls > 0)) {
          weeks[g.round] = weeks[g.round] || {}; pairs[g.round] = pairs[g.round] || {};
          weeks[g.round][team] = { r: rows.reduce((a, x) => a + x.runs, 0), b: rows.reduce((a, x) => a + x.balls, 0), o: rows.filter((x) => x.out).length, n: rows.length };
          pairs[g.round][team] = other && other.name;
        }
        const T = teams[team] || (teams[team] = { i: 0, r: 0, b: 0, o: 0, m: {} });
        // An innings only counts if somebody faced a ball. Cancelled or forfeited games can still list batters
        // with zero balls, which was inflating innings counts (and so runs and wickets per innings).
        if (rows.some((x) => x.balls > 0)) T.i++;
        for (const x of rows) {
          T.r += x.runs; T.b += x.balls;
          if (x.out) { T.o++; T.m[x.mode] = (T.m[x.mode] || 0) + 1; }
          if (!x.name || !x.id) continue; // hidden or fill-in players count for the team only
          // PlayHQ can give one child several ids (fill-in or permit entries), so batters are matched on team + name.
          const key = team + "|" + x.name;
          const P = players[key] || (players[key] = { n: (team === US && NAME_OVERRIDES[x.name]) || x.name, t: team, i: 0, r: 0, b: 0, o: 0, m: {} });
          P.i++; P.r += x.runs; P.b += x.balls;
          if (x.out) { P.o++; P.m[x.mode] = (P.m[x.mode] || 0) + 1; }
        }
      }
    }
  }
  const row = (P) => [P.n, P.i, P.r, P.o ? +(P.r / P.o).toFixed(1) : null, P.b ? +(100 * P.r / P.b).toFixed(1) : null,
    Object.entries(P.m).sort((a, b) => b[1] - a[1])[0]?.[0] || "—"];
  const all = Object.values(players);
  for (const P of all) { const a = ADJUST_PLAYERS[P.t + "|" + P.n]; if (a) Object.assign(P, a); }
  all.push(...ADD_PLAYERS.map((P) => ({ ...P })));
  all.sort((a, b) => b.r - a.r);
  const top = {}; // every batter, most runs first
  for (const t of Object.keys(teams)) top[t] = all.filter((p) => p.t === t).map(row);
  // League benchmarks: pooled over every batter with 4+ innings and every bowler with 6+ overs.
  const bat = all.filter((p) => p.i >= 4 && !ADJUST_PLAYERS[p.t + "|" + p.n]);
  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
  const bowl = Object.values(bowlers).filter((p) => p.balls >= 36);
  const league = {
    bat: { n: bat.length, rpi: +(sum(bat, "r") / sum(bat, "i")).toFixed(2), avg: +(sum(bat, "r") / sum(bat, "o")).toFixed(2), sr: +(100 * sum(bat, "r") / sum(bat, "b")).toFixed(1), bpi: +(sum(bat, "b") / sum(bat, "i")).toFixed(1), bpo: +(sum(bat, "b") / sum(bat, "o")).toFixed(1) },
    bowl: { n: bowl.length, econ: +(6 * sum(bowl, "r") / sum(bowl, "balls")).toFixed(2), wpo: +(6 * sum(bowl, "w") / sum(bowl, "balls")).toFixed(3), xpo: +(6 * sum(bowl, "x") / sum(bowl, "balls")).toFixed(3) },
  };
  const standings = (grade.ladder && grade.ladder[0] && grade.ladder[0].standings) || [];
  const ladder = Object.fromEntries(standings.map((s, i) => [s.team.name, i + 1]));
  return {
    updated: new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Melbourne" }),
    rounds: current > 1 ? `1–${current}` : String(current),
    grade: `${grade.name} · Eastern Cricket Association · ${grade.season ? grade.season.name : ""}`,
    us: US, ladder, teams, top, league,
    compTop: all.map((P) => { const r = row(P); return [r[0], P.t, ...r.slice(1)]; }),
    weeks: { games: Object.keys(weeks).map(Number).filter((r) => weeks[r][US]).sort((x, y) => x - y).map((r) => [r, pairs[r][US]]), W: weeks, B: bowls },
    games: games.filter(Boolean).length,
  };
}

