// The body of a team's card. Pure, so it can be tested with node; values and ranks come ready from the pipeline.
import { CONFERENCES } from "./divisions.ts";
import { escapeHtml } from "./layout.ts";
import type { Row } from "./stats.ts";
import { TEAM_COLORS, TEAM_NAMES } from "./teamColors.ts";
import { tile } from "./skaterCard.ts";
import { seasonLabel } from "./table.ts";

const num = (row: Row | undefined, key: string) => Number(row?.[key] ?? 0);
const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;

export const GROUPS: [string, [string, string, (v: number) => string][]][] = [
  ["Results", [["ptspct", "Points %", (v) => v.toFixed(1)]]],
  ["5on5 goals", [["gf5", "GF/60", (v) => v.toFixed(2)], ["ga5", "GA/60", (v) => v.toFixed(2)], ["gfpct", "GF%", (v) => v.toFixed(1)]]],
  ["5on5 expected goals", [["xgf5", "xGF/60", (v) => v.toFixed(2)], ["xga5", "xGA/60", (v) => v.toFixed(2)], ["xgfpct", "xGF%", (v) => v.toFixed(1)]]],
  ["Special teams", [["ppg", "PP goals/60", (v) => v.toFixed(2)], ["pkga", "PK goals against/60", (v) => v.toFixed(2)]]],
  ["Finishing and goaltending", [["finish", "Goals minus xG", signed], ["goalie", "Goals saved above expected", signed]]],
];

// A rank is missing only when there is nothing to rank, such as no power play yet.
const cell = (row: Row | undefined, key: string, format: (v: number) => string) => {
  const rank = num(row, `r_${key}`);
  return rank
    ? `<td>${format(num(row, `c_${key}`))}</td><td><span class="rank rank-${rank <= 10 ? "high" : rank > 22 ? "low" : "mid"}">${rank}</span></td><td>${num(row, `d_${key}`)}</td>`
    : `<td>–</td><td>–</td><td>–</td>`;
};

const table = (label: string, head: string, body: string, foot = "") =>
  `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table class="porssi-table card-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;

const th = (labels: string[]) => labels.map((l) => `<th scope="col">${l}</th>`).join("");
const section = (title: string, body: string) => `<section class="stat-card"><h2>${title}</h2>${body}</section>`;

// the summary card's tiles: two rows of five, goals over expected goals
const SUMMARY: [string, string][] = [
  ["gf5", "Goals for"], ["ga5", "Goals against"], ["gfpct", "Goal share"], ["ppg", "Power play"], ["finish", "Finishing"],
  ["xgf5", "xGoals for"], ["xga5", "xGoals against"], ["xgfpct", "xGoal share"], ["pkga", "Penalty kill"], ["goalie", "Goaltending"],
];
const FORMATS = new Map(GROUPS.flatMap(([, metrics]) => metrics.map(([key, , format]) => [key, format])));
const ordinal = (n: number) => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** The playoff share of a stored forecast: certain only when the NHL standings say the spot is clinched. */
export const playoffShare = (odds: Record<string, unknown> | undefined) =>
  odds?.clinched ? "100%" : percent(Number(odds?.p_playoffs ?? 0) * 100);

// where the season ends, worst first; each is the chance of reaching a stage minus that of going further
const STAGES = ["Miss playoffs", "Out in round 1", "Out in round 2", "Out in conference final", "Lose Cup final", "Win the Cup"];

export type Opponents = Record<string, [string, number][]>; // round number -> [team, share of all simulations]

// A simulated share (0-100). Never 100%: a team can win every simulation without having clinched.
export const percent = (v: number) => (v > 0 && v < 0.5 ? "&lt;1%" : v >= 99.5 ? "&gt;99%" : `${Math.round(v)}%`);

// A golf flag: the season ends early.
const MISSED = `<svg viewBox="0 0 24 24" width="28" height="28" role="img" aria-label="Miss playoffs" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 19V3l10 4-10 4"/><ellipse cx="8" cy="19.5" rx="6" ry="2"/><circle cx="18" cy="18" r="1.6"/></svg>`;

/** Bars of the likeliest first round opponents, as a share of all simulations, and of missing the playoffs. */
function matchups(abbrev: string, odds: Row, opponents: Opponents): string {
  const likely = (opponents[1] ?? []).filter(([team]) => TEAM_NAMES[team]).slice(0, 5);
  if (!likely.length) return "";
  const miss = Math.max(1 - num(odds, "p_playoffs"), 0);
  const longest = Math.max(miss, ...likely.map(([, p]) => p));
  const bar = (p: number, colour: string) => `<i style="width:${((p / longest) * 100).toFixed(1)}%;background:${colour}"></i><b>${percent(p * 100)}</b>`;
  const logo = (team: string, theme: string) => `<img class="sc-logo-${theme}" src="https://assets.nhle.com/logos/nhl/svg/${team}_${theme}.svg" alt="${TEAM_NAMES[team]}" width="48" height="32" loading="lazy">`;
  return `<div class="matchups"><h3>Round 1 matchup odds</h3><ul>${likely.map(([team, p]) =>
    `<li><a href="/team/${team}" title="${TEAM_NAMES[team]}">${logo(team, "light")}${logo(team, "dark")}</a><span>${bar(p, TEAM_COLORS[team] ?? "var(--accent)")}</span></li>`).join("")}
    <li><em title="Miss playoffs">${MISSED}</em><span>${bar(miss, "var(--muted)")}</span></li></ul>
    <p class="card-note">The ${likely.length} likeliest opponents, of all simulated seasons.</p></div>`;
}

function forecast(abbrev: string, odds: Row, opponents: Opponents): string {
  const reach = [1, num(odds, "p_playoffs"), num(odds, "p_round2"), num(odds, "p_conf_final"), num(odds, "p_final"), num(odds, "p_cup"), 0];
  let start = 0;
  const shares = STAGES.map((_, i) => Math.max(reach[i] - reach[i + 1], 0) * 100);
  const slices = shares.map((share, i) => {
    const offset = 25 - start; // from twelve o'clock, clockwise
    start += share;
    return `<circle class="sc-s${i}" cx="21" cy="21" r="15.915" stroke-dasharray="${share.toFixed(2)} ${(100 - share).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>`;
  });
  return section("Season forecast", `<div class="forecast"><div class="sc-forecast">
    <svg viewBox="0 0 42 42" role="img" aria-label="Playoff odds ${playoffShare(odds)}">${slices.join("")}
      <text x="21" y="21.5">${playoffShare(odds)}</text><text class="sc-sub" x="21" y="26">playoffs</text></svg>
    <ul>${STAGES.map((label, i) => `<li class="sc-s${i}"><span>${label}</span><b>${percent(shares[i])}</b></li>`).join("")}</ul>
  </div>
  ${matchups(abbrev, odds, opponents)}</div>
  <p class="card-note">As of ${escapeHtml(String(odds.as_of))}, from a separate model (Morning Hockey): indicative.</p>`);
}

/** The card on top of the team page. Tiles show the value and are coloured by the league rank. */
function summary(abbrev: string, selected: number, season: Row, nav: string, odds?: Row): string {
  const division = Object.values(CONFERENCES).flatMap(Object.entries).find(([, teams]) => (teams as string[]).includes(abbrev))?.[0];
  const rank = num(season, "r_ptspct"), place = num(season, "d_ptspct");
  const logo = (theme: string) => `<img class="sc-logo sc-logo-${theme}" src="https://assets.nhle.com/logos/nhl/svg/${abbrev}_${theme}.svg" data-share="/img/logo/${abbrev}_${theme}.svg" alt="" width="72" height="48">`;
  const hero = [["Points %", rank ? num(season, "c_ptspct").toFixed(1) : "–"],
    ...(odds ? [["Projected points", num(odds, "exp_points").toFixed(0)], ["Playoff odds", playoffShare(odds)]] : []),
    ["Team WAR", num(season, "war").toFixed(1)]];
  const tiles = SUMMARY.map(([key, label]) => {
    const r = num(season, `r_${key}`);
    return tile(label, r ? FORMATS.get(key)!(num(season, `c_${key}`)) : "–", true, r ? Math.round(((32 - r) / 31) * 100) : NaN);
  });
  const name = TEAM_NAMES[abbrev] ?? abbrev;
  return `<article class="sc sc-team" style="--team:${TEAM_COLORS[abbrev] ?? "var(--accent)"}" data-file="${escapeHtml(name)} ${seasonLabel(selected)}">
    <header class="sc-head">
      ${logo("light") + logo("dark")}
      <div class="sc-who"><h1>${escapeHtml(name)}</h1>
        <p>${num(season, "pts")} points in ${num(season, "gp")} games${rank ? ` · ${ordinal(rank)} in NHL` : ""}${place && division ? ` · ${ordinal(place)} in ${division}` : ""}</p>
        <p>${seasonLabel(selected)}</p></div>
    </header>
    ${nav}
    <div class="sc-hero" data-cols="${hero.length}">${hero.map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`).join("")}</div>
    <h2>Team profile</h2><div class="sc-tiles sc-five" data-cols="5">${tiles.join("")}</div>
    <p class="sc-note">Goals and xGoals at 5on5 per 60, special teams per 60, finishing and goaltending in all situations. Colour: rank of 32.${odds ? ` Forecast as of ${escapeHtml(String(odds.as_of))}, from a separate model (Morning Hockey): indicative.` : ""}</p>
  </article>
  <p class="sc-actions"><button type="button" class="filter-btn sc-share" hidden>Share image</button>
    <a href="/glossary#card">What these values mean</a></p>`;
}

// the per player breakdown; goalies have no parts
const PARTS: [string, string][] = [["ev_off", "EV Off"], ["ev_def", "EV Def"], ["pp_off", "PP"], ["pk_def", "PK"], ["pen", "Pen"], ["shoot", "Shooting"]];

function breakdown(selected: number, players: Row[]): string {
  if (!players.length) return `<p class="empty-note">No WAR values for this season.</p>`;
  const sum = (key: string) => players.reduce((total, p) => total + num(p, key), 0).toFixed(2);
  const rows = [...players].sort((a, b) => num(b, "war") - num(a, "war")).map((p) =>
    `<tr><th scope="row"><a href="/player/${num(p, "id")}?season=${selected}">${escapeHtml(String(p.name))}</a></th><td>${escapeHtml(String(p.position))}</td><td>${num(p, "gp")}</td><td>${num(p, "war").toFixed(2)}</td>${
      PARTS.map(([key]) => `<td>${p.position === "G" ? "–" : num(p, key).toFixed(2)}</td>`).join("")}</tr>`).join("");
  return table("WAR by player", th(["Player", "Pos", "GP", "WAR", ...PARTS.map(([, label]) => label)]),
    rows, `<tr><th scope="row">Total</th><td></td><td></td><td>${sum("war")}</td>${PARTS.map(([key]) => `<td>${sum(key)}</td>`).join("")}</tr>`);
}

/** season, recent: the team's all strengths values for the season and the last 10 games; players: its war_rows. */
export function teamCard(abbrev: string, selected: number, seasons: number[], season: Row, recent: Row | undefined, players: Row[], odds?: Row, opponents: Opponents = {}): string {
  const picker = seasons.map((s) => `<a class="filter-btn${s === selected ? " active" : ""}" href="?season=${s}">${seasonLabel(s)}</a>`).join("");
  const stats = GROUPS.map(([title, metrics]) => section(title, table(title,
    th(["Measure", "Season", "NHL rank", "Div rank", "Last 10", "NHL rank", "Div rank"]),
    metrics.map(([key, label, format]) => `<tr><th scope="row">${label}</th>${cell(season, key, format)}${cell(recent, key, format)}</tr>`).join("")))).join("");

  const parts: [string, string][] = [["war", "Total"], ["war_f", "Forwards"], ["war_d", "Defense"], ["war_g", "Goalies"], ["war_ev_off", "EV Off"],
    ["war_ev_def", "EV Def"], ["war_pp_off", "PP"], ["war_pk_def", "PK"], ["war_pen", "Pen"], ["war_shoot", "Shooting"]];
  const wins = `<dl class="card-values">${parts.map(([key, label]) => `<div><dt>${label}</dt><dd>${num(season, key).toFixed(1)}</dd></div>`).join("")}</dl>`;
  const nav = `<nav class="season-picker" aria-label="Season">${picker}<a class="filter-btn compare-link" href="/compare?type=teams&amp;season=${selected}&amp;id=${abbrev}">Compare</a></nav>`;
  return `${summary(abbrev, selected, season, nav, odds)}
    ${stats}
    ${section("Wins above replacement", `${wins}<p class="card-note">A traded player counts for the latest team.</p>`)}
    ${odds ? forecast(abbrev, odds, opponents) : ""}
    ${section("WAR by player", breakdown(selected, players))}
    <p class="card-note">Rank 1 is best, also for the against columns. League ranks are out of 32, division ranks out of 8. Points ties are broken by regulation wins, then regulation and overtime wins, then wins. Goaltending sums the team's goalies' goals saved above expected, empty net and shootouts excluded. <a href="/methodology">Methodology</a></p>`;
}
