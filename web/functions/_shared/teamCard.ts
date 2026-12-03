// The body of a team's card. Pure, so it can be tested with node; values and ranks come ready from the pipeline.
import { escapeHtml } from "./layout.ts";
import type { Row } from "./stats.ts";
import { TEAM_NAMES } from "./teamColors.ts";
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

const table = (label: string, head: string, body: string) =>
  `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table class="porssi-table card-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;

const th = (labels: string[]) => labels.map((l) => `<th scope="col">${l}</th>`).join("");
const section = (title: string, body: string) => `<section class="stat-card"><h2>${title}</h2>${body}</section>`;

/** season, recent: the team's all strengths values for the season and the last 10 games; players: its war_rows. */
export function teamCard(abbrev: string, selected: number, seasons: number[], season: Row, recent: Row | undefined, players: Row[]): string {
  const picker = seasons.map((s) => `<a class="filter-btn${s === selected ? " active" : ""}" href="?season=${s}">${seasonLabel(s)}</a>`).join("");
  const big = (label: string, value: string) => `<div class="stat-card big-stat"><span>${label}</span><b>${value}</b></div>`;
  const stats = GROUPS.map(([title, metrics]) => section(title, table(title,
    th(["Measure", "Season", "NHL rank", "Div rank", "Last 10", "NHL rank", "Div rank"]),
    metrics.map(([key, label, format]) => `<tr><th scope="row">${label}</th>${cell(season, key, format)}${cell(recent, key, format)}</tr>`).join("")))).join("");

  const parts: [string, string][] = [["war", "Total"], ["war_f", "Forwards"], ["war_d", "Defense"], ["war_g", "Goalies"], ["war_ev_off", "EV Off"],
    ["war_ev_def", "EV Def"], ["war_pp_off", "PP"], ["war_pk_def", "PK"], ["war_pen", "Pen"], ["war_shoot", "Shooting"]];
  const wins = `<dl class="card-values">${parts.map(([key, label]) => `<div><dt>${label}</dt><dd>${num(season, key).toFixed(1)}</dd></div>`).join("")}</dl>`;
  const top = players.length
    ? table("Top players by WAR", th(["Player", "Pos", "GP", "WAR"]), [...players].sort((a, b) => num(b, "war") - num(a, "war")).slice(0, 5)
        .map((p) => `<tr><th scope="row"><a href="/player/${num(p, "id")}?season=${selected}">${escapeHtml(String(p.name))}</a></th><td>${escapeHtml(String(p.position))}</td><td>${num(p, "gp")}</td><td>${num(p, "war").toFixed(2)}</td></tr>`).join(""))
    : `<p class="empty-note">No WAR values for this season.</p>`;

  return `<div class="player-head"><img src="https://assets.nhle.com/logos/nhl/svg/${abbrev}_light.svg" alt="" width="96" height="96">
      <div><h1>${TEAM_NAMES[abbrev] ?? abbrev}</h1><p class="subtitle">Team card · ${seasonLabel(selected)}</p></div></div>
    <nav class="season-picker" aria-label="Season">${picker}<a class="filter-btn compare-link" href="/compare?type=teams&amp;season=${selected}&amp;id=${abbrev}">Compare</a></nav>
    <div class="big-stats">${big("Games", String(num(season, "gp")))}${big("Points", String(num(season, "pts")))}${big("NHL rank", num(season, "r_ptspct") ? String(num(season, "r_ptspct")) : "–")}${big("Team WAR", num(season, "war").toFixed(1))}</div>
    ${stats}
    ${section("Wins above replacement", `${wins}<p class="card-note">A traded player counts for the latest team.</p>`)}
    ${section("Top 5 players by WAR", top)}
    <p class="card-note">Rank 1 is best, also for the against columns. League ranks are out of 32, division ranks out of 8. Points ties are broken by regulation wins, then regulation and overtime wins, then wins. Goaltending sums the team's goalies' goals saved above expected, empty net and shootouts excluded. <a href="/methodology">Methodology</a></p>`;
}
