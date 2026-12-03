// The Playoff odds tab of the Teams page: the stored Morning Hockey forecast, nothing computed but the order.
import { CONFERENCES } from "./divisions.ts";
import { escapeHtml } from "./layout.ts";
import type { Row } from "./stats.ts";
import { percent, playoffShare } from "./teamCard.ts";
import { teamColor, TEAM_NAMES } from "./teamColors.ts";

const STEPS: [string, string][] = [["Make playoffs", "p_playoffs"], ["Win round 1", "p_round2"], ["Win round 2", "p_conf_final"], ["Win conference", "p_final"], ["Win the Cup", "p_cup"]];

const num = (row: Row | undefined, key: string) => Number(row?.[key] ?? 0);
const share = (p: number) => percent(p * 100);
const logo = (team: string) => ["light", "dark"].map((theme) =>
  `<img class="sc-logo-${theme}" src="https://assets.nhle.com/logos/nhl/svg/${team}_${theme}.svg" alt="" width="36" height="24" loading="lazy">`).join("");

/** Wild card order by projected points: three per division, two wild cards, the cut line, the rest. */
export function wildCard(divisions: Record<string, string[]>, points: (team: string) => number) {
  const sorted = (teams: string[]) => [...teams].sort((a, b) => points(b) - points(a) || a.localeCompare(b));
  const order = Object.entries(divisions).sort(([a], [b]) => b.localeCompare(a)).map(([name, teams]) => [name, sorted(teams)] as const);
  const rest = sorted(order.flatMap(([, teams]) => teams.slice(3)));
  return [...order.map(([name, teams]) => [name, teams.slice(0, 3)] as const), ["Wild card", rest.slice(0, 2)] as const, ["", rest.slice(2)] as const];
}

/** odds and standings: one row per team, keyed by abbreviation. */
export function oddsView(odds: Map<string, Row>, standings: Map<string, Row>): string {
  const chip = (p: number, text = share(p)) => `<td><span class="po-chip" style="--a:${(8 + p * 52).toFixed(0)}%">${text}</span></td>`;
  const row = (team: string) => {
    const o = odds.get(team), s = standings.get(team);
    return `<tr><th scope="row"><a href="/team/${team}" title="${TEAM_NAMES[team]}">${logo(team)}${team}</a></th><td>${num(s, "gp")}</td><td>${num(s, "pts")}</td><td>${o ? num(o, "exp_points").toFixed(0) : "–"}</td>${chip(num(o, "p_playoffs"), playoffShare(o))}${chip(num(o, "p_cup"))}</tr>`;
  };
  const conferences = Object.entries(CONFERENCES).reverse(); // West first
  const tables = conferences.map(([name, divisions]) => `<section class="stat-card"><h2>${name}ern Conference</h2>
    <div class="table-wrap"><table class="po"><thead><tr><th>Team</th><th>GP</th><th>Pts</th><th title="Projected points">Proj.</th><th>Playoffs</th><th>Cup</th></tr></thead>
    ${wildCard(divisions, (t) => num(odds.get(t), "exp_points")).map(([group, teams]) =>
      `<tbody${group ? "" : ' class="po-out"'}>${group ? `<tr class="po-group"><th colspan="6" scope="colgroup">${group}</th></tr>` : ""}${teams.map(row).join("")}</tbody>`).join("")}
    </table></div></section>`);

  const panels = STEPS.map(([, key], i) => {
    const longest = Math.max(...[...odds.values()].map((o) => num(o, key)), 0.01);
    return `<div class="po-panel po-p${i}">${conferences.map(([name, divisions]) => `<div class="matchups"><h3>${name}</h3><ul>${
      Object.values(divisions).flat().sort((a, b) => num(odds.get(b), key) - num(odds.get(a), key)).map((team) =>
        `<li><a href="/team/${team}" title="${TEAM_NAMES[team]}">${logo(team)}<span class="sr-only">${TEAM_NAMES[team]}</span></a><span><i style="width:${((num(odds.get(team), key) / longest) * 100).toFixed(1)}%;background:${teamColor(team)}"></i><b>${key === "p_playoffs" ? playoffShare(odds.get(team)) : share(num(odds.get(team), key))}</b></span></li>`).join("")
    }</ul></div>`).join("")}</div>`;
  });

  const asOf = [...odds.values()].map((o) => String(o.as_of)).sort().at(-1) ?? "";
  return `<p class="subtitle">Ordered by projected points. As of ${escapeHtml(asOf)}, from a separate model (Morning Hockey): indicative.</p>
    <div class="po-grid">${tables.join("")}</div>
    <section class="stat-card"><h2>Round by round</h2><div class="po-rounds">
      ${STEPS.map(([label], i) => `<input type="radio" name="round" id="po-r${i}"${i ? "" : " checked"}><label for="po-r${i}">${label}</label>`).join("")}
      ${panels.join("")}
    </div></section>`;
}
