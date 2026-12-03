// The body of a player's card. Pure, so it can be tested with node; the values come ready from the pipeline.
import { escapeHtml } from "./layout.ts";
import { GOALIE_TABS, PACE, SKATER_TABS, type Column, type Row } from "./stats.ts";
import { formatValue, seasonLabel } from "./table.ts";

const num = (row: Row, key: string) => Number(row[key] ?? 0);
const war = (value: number) => value.toFixed(2).replace(/^-(0\.00)$/, "$1");

export function role(row: Row): string {
  const rank = num(row, "role_rank");
  if (!rank) return "";
  if (row.position === "D") return rank <= 6 ? `${["1st", "2nd", "3rd"][Math.ceil(rank / 2) - 1]} pair` : "depth defense";
  return rank <= 12 ? `${["1st", "2nd", "3rd", "4th"][Math.ceil(rank / 3) - 1]} line` : "depth forward";
}

const PERCENTILES: [string, string, ((r: Row) => number)?][] = [
  ["war", "WAR"], ["ev_off", "EV offence"], ["ev_def", "EV defence"], ["pp_off", "Power play"],
  ["pk_def", "Penalty kill"], ["shoot", "Finishing"], ["pen", "Penalties"], ["g60", "5on5 goals/60"], ["a160", "5on5 primary assists/60"],
];
const USAGE: Record<string, string> = { pp_off: "toi_pp", pk_def: "toi_pk" };

/** NA: under a minute a game of the special team. "–": nobody to compare with. */
function percentileRow(row: Row, key: string, label: string): string {
  const used = !USAGE[key] || num(row, USAGE[key]) >= 60 * num(row, "gp");
  const pct = used && num(row, "cmp_n") ? num(row, `pct_${key}`) : null;
  const text = pct === null ? (used ? "–" : "NA") : String(pct);
  // WAR parts are shown, as they are ranked, per 84 games; a defenseman's total without finishing
  const value = key === "g60" || key === "a160" ? num(row, key)
    : num(row, "gp") ? (PACE * (num(row, key) - (key === "war" && row.position === "D" ? num(row, "shoot") : 0))) / num(row, "gp") : 0;
  if (key === "war" && row.position === "D") label = "WAR without finishing";
  return `<tr><th scope="row">${label}</th>
    <td class="pct-cell"><span class="pct-bar" aria-hidden="true"><span style="width:${pct ?? 0}%"></span></span></td>
    <td class="pct-num">${text}</td><td>${used ? war(value) : "NA"}</td></tr>`;
}

const big = (label: string, value: string) => `<div class="stat-card big-stat"><span>${label}</span><b>${value}</b></div>`;

/** Bars of WAR per 84 games by season, oldest first; negative ones hang below the line. */
function trend(rows: Row[]): string {
  const values = [...rows].reverse().map((r) => ({ season: seasonLabel(num(r, "season")), v: num(r, "gp") ? (PACE * num(r, "war")) / num(r, "gp") : 0 }));
  const max = Math.max(1, ...values.map((p) => Math.abs(p.v)));
  const height = values.some((p) => p.v < 0) ? 155 : 95; // room under the line only when needed
  const bars = values.map((p, i) => {
    const h = (Math.abs(p.v) / max) * 50;
    const x = i * 90 + 15;
    return `<rect x="${x}" y="${p.v >= 0 ? 70 - h : 70}" width="60" height="${h}"/>
      <text x="${x + 30}" y="${p.v >= 0 ? 64 - h : 84 + h}">${p.v.toFixed(1)}</text><text x="${x + 30}" y="${height - 5}">${p.season}</text>`;
  });
  return `<svg class="trend" viewBox="0 0 ${values.length * 90} ${height}" style="max-width:${values.length * 110}px" role="img" aria-label="WAR per 84 games: ${values.map((p) => `${p.season} ${p.v.toFixed(1)}`).join(", ")}">
    <line x1="0" x2="${values.length * 90}" y1="70" y2="70"/>${bars.join("")}</svg>`;
}

const miniTable = (label: string, head: string[], body: string[][]) =>
  `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table class="porssi-table card-table">
    <thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${body.map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>
  </table></div>`;

const values = (columns: Column[], row: Row) => `<dl class="card-values">${columns
  .map((c) => `<div><dt title="${escapeHtml(c.help)}">${c.label}</dt><dd>${formatValue(c.value(row, "total"), c.format, "total")}</dd></div>`).join("")}</dl>`;

const section = (title: string, body: string) => `<section class="stat-card"><h2>${title}</h2>${body}</section>`;

/**
 * rows: the player's war_rows values by season, newest first. selected: the season shown.
 * goalie: that season's goalie_rows values at all strengths, for goalies.
 */
export function playerCard(rows: Row[], selected: number, goalie?: Row): string {
  const row = rows.find((r) => num(r, "season") === selected) ?? rows[0];
  const isGoalie = row.position === "G";
  const age = num(row, "age");
  const facts = [isGoalie ? "Goalie" : String(row.position), String(row.team), age ? `age ${age}` : "age –", role(row)].filter(Boolean);
  const picker = rows.map((r) => `<a class="filter-btn${r === row ? " active" : ""}" href="?season=${num(r, "season")}">${seasonLabel(num(r, "season"))}</a>`).join("");
  const head = `<div class="player-head" style="--team:var(--accent)">
      ${row.headshot ? `<img src="${escapeHtml(String(row.headshot))}" alt="" width="96" height="96">` : ""}
      <div><h1>${escapeHtml(String(row.name))}</h1><p class="subtitle">${escapeHtml(facts.join(" · "))}</p></div></div>
    <nav class="season-picker" aria-label="Season">${picker}<a class="filter-btn compare-link" href="/compare?type=${isGoalie ? "goalies" : "skaters"}&amp;season=${num(row, "season")}&amp;id=${num(row, "id")}">Compare</a></nav>
    <div class="big-stats">${big("3-season weighted WAR/84", war(num(rows[0], "war3")))}${big("WAR this season shown", war(num(row, "war")))}${big("WAR/84", num(row, "gp") ? war((PACE * num(row, "war")) / num(row, "gp")) : "–")}${big("Games", String(num(row, "gp")))}</div>`;

  let main: string;
  if (isGoalie) {
    const g = { ...goalie, strength: "all" } as Row;
    const pick = (tab: keyof typeof GOALIE_TABS, keys: string[]) =>
      GOALIE_TABS[tab].columns("for").filter((c) => keys.includes(c.key));
    main = goalie
      ? section("Shot stopping", values(pick("overview", ["sv_pct", "sog", "goals", "xga", "gsax", "gsax60"]), g)) +
        section("By danger", values(GOALIE_TABS.danger.columns("for").filter((c) => c.key !== "gp"), g)) +
        section("Rebounds", values(pick("rebounds", ["rebound", "x_rebound", "froze", "x_froze"]), g))
      : `<p class="empty-note">No goalie statistics for this season.</p>`;
  } else {
    const compared = num(row, "cmp_n");
    const note = compared
      ? `Percentile: share of ${compared} ${row.position === "D" ? "defensemen" : "forwards"} with over 200 minutes at 5on5${row.cmp_season ? ` in ${seasonLabel(num(row, "cmp_season"))}` : ""} that the player beats.${num(row, "toi_5v5") <= 12000 ? " This player is under that limit: read with great care." : ""} The gap in value between percentiles is much larger at the ends than in the middle.`
      : "Too few players have 200 minutes at 5on5 for a comparison yet.";
    main = section("Percentiles", `<p class="card-note">${note}</p>
      <table class="pct-table"><thead><tr><th scope="col">Part</th><th></th><th scope="col">Pct</th><th scope="col">Value</th></tr></thead>
      <tbody>${PERCENTILES.map(([key, label]) => percentileRow(row, key, label)).join("")}</tbody></table>
      <p class="card-note">WAR parts are wins per 84 games; the last two rows are per 60 minutes. PP and PK show NA under a minute a game.</p>`);
  }

  const parts = isGoalie ? [] : SKATER_TABS.war.columns("for").filter((c) => ["ev_off", "ev_def", "pp_off", "pk_def", "pen", "shoot"].includes(c.key));
  const history = miniTable("WAR by season", ["Season", "Team", "GP", "WAR", ...(isGoalie ? ["Goals vs avg"] : parts.map((c) => c.label))],
    rows.map((r) => [seasonLabel(num(r, "season")), escapeHtml(String(r.team)), String(num(r, "gp")), war(num(r, "war")),
      ...(isGoalie ? [war(num(r, "gaa_gsax"))] : parts.map((c) => war(num(r, c.key))))]));

  return `${head}${main}${section("By season", `${trend(rows)}<p class="card-note">Bars: WAR per 84 games. A season in progress is unstable. Several seasons say more than one.</p>${history}`)}
    <p class="card-note">A card describes recent performance as this model estimates it, not who is the better player. <a href="/methodology">Methodology</a></p>`;
}
