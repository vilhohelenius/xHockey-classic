import { chartPoints, chartSection, chartState } from "../functions/_shared/chart.ts";
import { wildCard } from "../functions/_shared/oddsPage.ts";
import { compareView, resolve } from "../functions/_shared/compare.ts";
import { lineNames } from "../functions/_shared/tablePage.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { percent, playoffShare, teamCard } from "../functions/_shared/teamCard.ts";
import { playerCard } from "../functions/_shared/playerCard.ts";
import { GOALIE_TABS, SKATER_TABS, TEAM_TABS } from "../functions/_shared/stats.ts";
import { formatValue, GOALIES, href, matches, LINES, SKATERS, parseState, shortName, sortRows } from "../functions/_shared/table.ts";

const seasons = [20262027, 20252026];
const rows = [
  { abbrev: "AAA", gp: 10, toi: 36000, xg_for: 20, xg_against: 20, goals_for: 30 },
  { abbrev: "BBB", gp: 20, toi: 72000, xg_for: 60, xg_against: 20, goals_for: 40 },
  { abbrev: "CCC", gp: 0, toi: 0, xg_for: 0, xg_against: 0, goals_for: 0 },
];
const column = (key: string) => TEAM_TABS.overview.columns("for").find((c) => c.key === key)!;

test("shares and scaled views", () => {
  assert.equal(column("xgf_pct").value(rows[1], "total"), 75);
  assert.equal(column("goals_for").value(rows[0], "game"), 3);
  assert.equal(column("goals_for").value(rows[1], "p60"), 2);
  assert.equal(column("goals_for").value(rows[2], "p60"), null);
});

test("sorting keeps missing values last in both directions", () => {
  for (const dir of ["asc", "desc"] as const) {
    assert.equal(sortRows(rows, column("xgf_pct"), "total", dir).at(-1)!.abbrev, "CCC");
  }
  assert.equal(sortRows(rows, column("goals_for"), "game", "desc")[0].abbrev, "AAA");
});

test("URL state round trip and bad input", () => {
  const bad = parseState(new URLSearchParams("season=1&strength=x&tab=__proto__&sort=drop&team=<b>"), seasons);
  assert.deepEqual([bad.season, bad.strength, bad.tab, bad.sort, bad.teams], [20262027, "5on5", "overview", "xgf_pct", []]);
  const state = parseState(new URLSearchParams("tab=chances&side=against&sort=high_goals_for&team=COL&team=CAR&view=p60"), seasons);
  assert.equal(state.sort, "high_goals_against");
  assert.deepEqual(parseState(new URLSearchParams(href(state, {}, seasons)), seasons), state);
});

test("score and venue adjusted columns only at 5on5", () => {
  const sva = TEAM_TABS.shooting.columns("for").find((c) => c.key === "sv_xg_for")!;
  assert.equal(sva.value({ strength: "5on5", sv_xg_for: 2 }, "total"), 2);
  assert.equal(sva.value({ strength: "all", sv_xg_for: 2 }, "total"), null);
});

test("formatting", () => {
  assert.equal(formatValue(null, "pct", "total"), "–");
  assert.equal(formatValue(3725, "time", "total"), "62:05");
  assert.equal(formatValue(2.5, "int", "game"), "2.50");
  assert.equal(formatValue(27, "count", "p60"), "27");
});

test("goalie columns and defaults", () => {
  const row = { gp: 2, toi: 7200, sog: 50, goals: 4, xga: 6, gsax_goals: 4 };
  const col = (key: string) => GOALIE_TABS.overview.columns("for").find((c) => c.key === key)!;
  assert.equal(col("sv_pct").value(row, "total"), 92);
  assert.equal(col("gsax").value(row, "total"), 2);
  assert.equal(col("gsax60").value(row, "game"), 1);
  const state = parseState(new URLSearchParams("mingp="), seasons, GOALIES);
  assert.deepEqual([state.strength, state.sort, state.mingp], ["all", "gsax", null]);
  const none = parseState(new URLSearchParams("mingp=0&tab=danger&strength=5on5"), seasons, GOALIES);
  assert.equal(none.mingp, 0);
  assert.deepEqual(parseState(new URLSearchParams(href(none, {}, seasons)), seasons, GOALIES), none);
});

test("skater columns and filters", () => {
  const row = { name: "Tim Stützle", position: "C", gp: 2, goals: 3, a1: 1, a2: 2, xg: 2 };
  const col = (key: string) => SKATER_TABS.overview.columns("for").find((c) => c.key === key)!;
  assert.deepEqual([col("points").value(row, "total"), col("points").value(row, "game"), col("gax").value(row, "total")], [6, 3, 1]);
  const state = parseState(new URLSearchParams("pos=F&q=stutz&view=p60"), seasons, SKATERS);
  const rel = SKATER_TABS.impact.columns("for").find((c) => c.key === "rel_xg")!;
  assert.equal(rel.value({ on_xg_for: 3, on_xg_against: 1, off_xg_for: 1, off_xg_against: 1 }, "total"), 25);
  assert.ok(matches(row, state));
  assert.ok(!matches({ ...row, position: "D" }, state));
  assert.deepEqual(parseState(new URLSearchParams(href(state, {}, seasons)), seasons, SKATERS), state);
});

test("short names", () => {
  assert.deepEqual(["Connor McDavid", "J.T. Miller", "James van Riemsdyk"].map(shortName), ["C. McDavid", "J.T. Miller", "J. van Riemsdyk"]);
});

test("WAR columns show only for rated rows at all strengths", () => {
  const col = (key: string) => SKATER_TABS.war.columns("for").find((c) => c.key === key)!;
  const row = { strength: "all", rated: 1, gp: 42, war: 2 };
  assert.deepEqual([col("war").value(row, "game"), col("war82").value(row, "total"), col("ev_off").value(row, "total")], [2, 4, 0]);
  assert.equal(col("war").value({ ...row, strength: "5on5" }, "total"), null);
  assert.equal(col("war").value({ strength: "all", gp: 41 }, "total"), null);
  const state = parseState(new URLSearchParams("tab=war"), seasons); // Teams default to 5on5 elsewhere
  assert.deepEqual([state.strength, state.sort, href(state, {}, seasons)], ["all", "war", "?tab=war"]);
  assert.deepEqual(parseState(new URLSearchParams(href(state, { strength: "5on5" }, seasons)), seasons).strength, "5on5");
});

test("player card: skater, goalie and missing values", () => {
  const skater = { season: 20262027, name: "A <b>", team: "AAA", position: "C", gp: 10, war: 1, toi_pp: 0, toi_pk: 900, role_rank: 2, cmp_n: 300, pct_war: 90, war3: 4 };
  const html = playerCard([skater], 20262027);
  assert.ok(html.includes("A &#60;b&#62;") && html.includes("1st line") && html.includes("Age –") && html.includes(">NA<"));
  assert.ok(!html.includes("<b>A") && !html.includes("NaN") && !html.includes("undefined"));
  const three = playerCard([{ ...skater, pct3_war: 77, pct_war: 90 }], 0);
  assert.ok(three.includes("3-season weighted") && three.includes("77%") && three.includes('href="/glossary#card"'));
  const thin = playerCard([{ season: 20262027, name: "B", team: "AAA", position: "D", gp: 1 }], 1);
  assert.ok(thin.includes("Too few players") && !thin.includes("NaN") && !thin.includes("undefined"));
  const goalie = playerCard([{ season: 20262027, name: "G", team: "AAA", position: "G", gp: 5 }], 20262027, { gp: 5, sog: 100, goals: 8, toi: 3600 });
  assert.ok(goalie.includes("92.0") && goalie.includes("By danger") && goalie.includes("Start by start") && goalie.includes("<tfoot>") && !goalie.includes("NaN"));
  const ranked = playerCard([{ season: 20262027, name: "G", team: "AAA", position: "G", gp: 5, cmp_n: 50, pct_war: 80 }], 20262027, { gp: 5 });
  assert.ok(ranked.includes("80%") && !ranked.includes("undefined") && !ranked.includes("NaN"));
});

test("team card: ranks, missing values and player links", () => {
  const season = { gp: 10, pts: 12, r_ptspct: 3, c_ptspct: 60, d_ptspct: 1, war: 5 };
  const html = teamCard("AAA", 20262027, [20262027], season, undefined, [{ id: 7, name: "<x>", position: "C", gp: 3, war: 1 }]);
  assert.ok(html.includes('href="/player/7?season=20262027"') && html.includes("&#60;x&#62;") && html.includes("rank-high"));
  assert.ok(html.includes("<td>–</td>") && !html.includes("NaN") && !html.includes("undefined"));
  assert.ok(html.includes("Team profile") && html.includes("3rd in NHL"));
  assert.ok(html.includes("<b>60.0</b>") && html.includes("<tfoot>") && !html.includes("Season forecast"));
  const odds = { as_of: "2026-12-03", exp_points: 101.4, p_playoffs: 0.9, p_round2: 0.6, p_conf_final: 0.3, p_final: 0.15, p_cup: 0.001 };
  const ahead = teamCard("AAA", 20262027, [20262027], season, undefined, [], odds);
  const against = teamCard("AAA", 20262027, [20262027], season, undefined, [], odds, { 1: [["EDM", 0.3]] });
  assert.ok(against.includes('href="/team/EDM"') && against.indexOf("Season forecast") > against.indexOf("</article>"));
  assert.ok(ahead.includes("<b>101</b>") && ahead.includes("<b>90%</b>") && ahead.includes("<b>10%</b>") && ahead.includes("&lt;1%"));
});

test("box WAR: every window, all strengths only", () => {
  const [, , war, per82] = SKATER_TABS.box.columns("for");
  assert.equal(war.value({ strength: "all", box_war: 1.5, gp: 10 }, "total"), 1.5);
  assert.equal(per82.value({ strength: "all", box_war: 1, gp: 42 }, "total"), 2);
  assert.equal(war.value({ strength: "5on5", box_war: 1.5 }, "total"), null);
});

test("a line links its players and has short names", () => {
  const html = lineNames({ name: "Hyman – McDavid", players: "1:Zach Hyman|2:Connor McDavid" });
  assert.ok(html.includes('href="/player/2"') && html.includes(">C. McDavid<") && html.includes(">Hyman<"));
  assert.equal(lineNames({ name: "A – B" }), "<span>A – B</span>");
});

test("a line is found by a player's first name too", () => {
  const state = parseState(new URLSearchParams("q=connor mc"), [20262027], LINES);
  assert.ok(matches({ position: "F", name: "Hyman – McDavid", players: "1:Zach Hyman|2:Connor McDavid" }, state));
});

test("lines are 5on5 season only and default to forward lines", () => {
  const state = parseState(new URLSearchParams("strength=pp&window=l10"), [20262027], LINES);
  assert.deepEqual([state.strength, state.window, state.pos], ["5on5", "season", "F"]);
});

test("a typed name resolves only when it means one player", () => {
  const options = [{ id: "1", name: "Sebastian Aho", label: "Sebastian Aho (CAR)" }, { id: "2", name: "Sebastian Aho", label: "Sebastian Aho (PIT)" }, { id: "3", name: "Connor McDavid", label: "Connor McDavid (EDM)" }];
  assert.deepEqual(["sebastian aho (pit)", "Sebastian Aho", "mcdav", ""].map((q) => resolve(q, options)), ["2", undefined, "3", undefined]);
});

test("goals against: the better rank has the longer bar and the star", () => {
  const team = (id: string, ga: number, rank: number) => ({ id, name: id, team: id, row: { gp: 10, c_ga5: ga, r_ga5: rank } });
  const html = compareView("teams", seasons, seasons[0], [team("BOS", 2, 1), team("TOR", 4, 20)], []);
  const [first, second] = html.split("<h3>GA/60</h3>")[1].split("</ul>")[0].split("</li>");
  assert.match(first, /width:100\.0%[\s\S]*★/);
  assert.match(second, /width:40\.6%/);
  assert.doesNotMatch(second, /★/);
});

test("wild card order: three per division, two wild cards, the rest", () => {
  const points: Record<string, number> = { A: 9, B: 8, C: 7, D: 3, E: 6, F: 5, G: 4, H: 2 };
  const groups = wildCard({ X: ["A", "B", "C", "D"], Y: ["E", "F", "G", "H"] }, (t) => points[t]);
  assert.deepEqual(groups.map(([name, teams]) => [name, teams.join("")]), [["Y", "EFG"], ["X", "ABC"], ["Wild card", "DH"], ["", ""]]);
});

test("a simulated share never reads as certain", () => {
  assert.deepEqual([100, 99.6, 99.4, 0.2].map(percent), ["&gt;99%", "&gt;99%", "99%", "&lt;1%"]);
});

test("only a clinched spot reads 100%", () => {
  assert.equal(playoffShare({ p_playoffs: 1 }), "&gt;99%");
  assert.equal(playoffShare({ p_playoffs: 1, clinched: 1 }), "100%");
});

test("chart: whitelisted filters, rates per 60 and the ice time limit", () => {
  const state = chartState(new URLSearchParams("games=x&strength=pp&mintoi=999"));
  assert.deepEqual([state.games, state.strength, state.mintoi], ["season", "pp", 20]);
  assert.equal(chartState(new URLSearchParams("games=l10")).mintoi, 0);
  const rows = [{ id: 1, name: "<b>", gp: 2, stats: JSON.stringify({ toi: 7200, on_xg_for: 6, on_xg_against: 4 }) },
    { id: 2, name: "B", gp: 1, stats: JSON.stringify({ toi: 60 }) }];
  const points = chartPoints(rows, chartState(new URLSearchParams()), true);
  assert.deepEqual(points.map((p) => [p.id, p.x, p.y]), [["1", 2, 3]]);
  const html = chartSection({ action: "/team/CAR", hidden: {}, state: chartState(new URLSearchParams()), points, season: 20262027, team: "CAR" });
  assert.ok(html.includes("Ice time a game: 60:00") && html.includes('data-href="/player/1?season=20262027"') && !html.includes('data-name="<b>'));
});
