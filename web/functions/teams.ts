import { CONFERENCES } from "./_shared/divisions.ts";
import { escapeHtml, page } from "./_shared/layout.ts";
import { TEAM_TABS, type Row, type Side, type TeamTab } from "./_shared/stats.ts";
import { formatValue, href, parseState, seasonLabel, sortRows, STRENGTHS, VIEWS, WINDOWS, type State } from "./_shared/table.ts";
import { teamColor } from "./_shared/teamColors.ts";

interface Env {
  DB: D1Database;
}

const logo = (abbrev: string, size: number) =>
  `<img src="https://assets.nhle.com/logos/nhl/svg/${abbrev}_light.svg" alt="" width="${size}" height="${size}" loading="lazy">`;

const option = (value: string | number, label: string, selected: boolean) =>
  `<option value="${value}"${selected ? " selected" : ""}>${label}</option>`;

const options = (map: object, current: string) =>
  Object.entries(map).map(([v, l]) => option(v, String(l), v === current)).join("");

function segmented(name: string, map: object, current: string): string {
  return `<fieldset class="toggle-group"><legend class="sr-only">${name}</legend>${Object.entries(map)
    .map(([v, l]) => `<label class="toggle-segment"><input type="radio" name="${name}" value="${v}"${v === current ? " checked" : ""}>${l}</label>`)
    .join("")}</fieldset>`;
}

/** Team checkboxes in one column per division, with buttons that select a whole conference or division. */
function teamList(picked: string[], abbrevs: string[]): string {
  const group = (label: string, teams: string[], css: string) =>
    `<button type="button" class="${css}" data-teams="${teams.join(" ")}">${label}</button>`;
  const conferences = Object.entries(CONFERENCES).map(([name, divisions]) => group(name, Object.values(divisions).flat(), "filter-btn conf-btn"));
  const columns = Object.values(CONFERENCES).flatMap((divisions) => Object.entries(divisions)).map(([name, teams]) => `
    <div class="division">${group(name, teams, "division-btn")}
      ${teams.filter((a) => abbrevs.includes(a)).map((a) => `<label><input type="checkbox" name="team" value="${a}"${picked.includes(a) ? " checked" : ""}>${logo(a, 20)}${a}</label>`).join("")}
    </div>`);
  return `${conferences.join("")}${columns.join("")}`;
}

function filters(state: State, seasons: number[], abbrevs: string[]): string {
  const columns = TEAM_TABS[state.tab].columns(state.side);
  const active = [state.strength !== "5on5", state.window !== "season", state.view !== "total", state.season !== seasons[0], state.teams.length > 0, state.mingp > 0].filter(Boolean).length;
  return `
  <details class="filter-panel">
    <summary class="filter-btn">Filters and sorting${active ? ` (${active})` : ""}</summary>
    <form class="table-filters" method="get">
      <input type="hidden" name="tab" value="${state.tab}">
      <input type="hidden" name="side" value="${state.side}">
      <select name="season" aria-label="Season">${seasons.map((s) => option(s, seasonLabel(s), s === state.season)).join("")}</select>
      <select name="strength" aria-label="Strength">${options(STRENGTHS, state.strength)}</select>
      ${segmented("window", WINDOWS, state.window)}
      ${segmented("view", VIEWS, state.view)}
      <details class="multi-select">
        <summary class="filter-btn">Teams${state.teams.length ? ` (${state.teams.length})` : ""}</summary>
        <div class="multi-select-list">
          ${teamList(state.teams, abbrevs)}
          <button type="submit" class="filter-btn active">Apply</button>
        </div>
      </details>
      <label class="min-gp">Min GP <input type="text" inputmode="numeric" name="mingp" size="3" value="${state.mingp || ""}"></label>
      <span class="sort-controls">
        <select name="sort" aria-label="Sort by">${option("name", "Sort: Team", state.sort === "name")}${columns.map((c) => option(c.key, `Sort: ${c.label}`, c.key === state.sort)).join("")}</select>
        <select name="dir" aria-label="Sort direction">${options({ desc: "High to low", asc: "Low to high" }, state.dir)}</select>
      </span>
      <noscript><button type="submit" class="filter-btn active">Apply</button></noscript>
    </form>
  </details>`;
}

function table(rows: Row[], state: State, seasons: number[]): string {
  const columns = TEAM_TABS[state.tab].columns(state.side);
  const header = (key: string, label: string, help?: string) => {
    const sorted = state.sort === key;
    const first = key === "name" ? "asc" : "desc";
    const dir = sorted ? (state.dir === "asc" ? "desc" : "asc") : first;
    const info = help
      ? `<button type="button" class="info-btn" popovertarget="help-${key}" aria-label="About ${label}">ⓘ</button><div id="help-${key}" class="help-pop" popover><b>${label}</b><p>${help}</p></div>`
      : "";
    return `<th scope="col"${sorted ? ` class="sort-${state.dir}" aria-sort="${state.dir}ending"` : ""}${help ? ` title="${escapeHtml(help)}"` : ""}><a href="${href(state, { sort: key, dir }, seasons)}">${label}</a>${info}</th>`;
  };
  const body = rows.map((row, i) => {
    const abbrev = escapeHtml(String(row.abbrev));
    return `<tr style="--team:${teamColor(String(row.abbrev))}"><td class="col-rank">${i + 1}</td>
      <th scope="row"><span class="team-cell">${logo(abbrev, 26)}${abbrev}</span></th>
      ${columns.map((c) => `<td${c.key === state.sort ? ' class="stat-strong"' : ""}>${formatValue(c.value(row, state.view), c.format, state.view)}</td>`).join("")}</tr>`;
  });
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="Team statistics">
    <table class="porssi-table">
      <thead><tr><th class="col-rank" scope="col">#</th>${header("name", "Team")}${columns.map((c) => header(c.key, c.label, c.help)).join("")}</tr></thead>
      <tbody>${body.join("")}</tbody>
    </table>
  </div>`;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const seasons = (await env.DB.prepare("SELECT DISTINCT season FROM team_stats ORDER BY season DESC").all<{ season: number }>()).results.map((r) => r.season);
  const heading = `<div class="page-header"><h1>Teams</h1></div>`;
  if (!seasons.length) return page(request, "Teams", "teams", `${heading}<p class="empty-note">No data yet.</p>`);

  const state = parseState(new URL(request.url).searchParams, seasons);
  const all = (await env.DB.prepare('SELECT * FROM team_stats WHERE season = ? AND "window" = ? AND strength = ?')
    .bind(state.season, state.window, state.strength).all<Row>()).results;
  const abbrevs = all.map((r) => String(r.abbrev)).sort();
  const columns = TEAM_TABS[state.tab].columns(state.side);
  const picked = all.filter((r) => (!state.teams.length || state.teams.includes(String(r.abbrev))) && Number(r.gp) >= state.mingp);
  const rows = sortRows(picked, columns.find((c) => c.key === state.sort), state.view, state.dir);

  const tabs = (Object.keys(TEAM_TABS) as TeamTab[]).map((tab) => {
    const sortChange = parseState(new URLSearchParams({ tab, side: state.side }), seasons);
    return `<a class="standings-tab${tab === state.tab ? " active" : ""}" href="${href(state, { tab, sort: sortChange.sort, dir: "desc" }, seasons)}">${TEAM_TABS[tab].label}</a>`;
  }).join("");
  const sides = TEAM_TABS[state.tab].sided
    ? `<div class="side-picker">${(["for", "against"] as Side[]).map((side) =>
        `<a class="filter-btn${side === state.side ? " active" : ""}" href="${href(state, { side, sort: state.sort.replace(/_(for|against)$/, `_${side}`) }, seasons)}">${side === "for" ? "For" : "Against"}</a>`).join("")}</div>`
    : "";

  return page(request, "Teams", "teams", `
    ${heading}
    ${filters(state, seasons, abbrevs)}
    <div class="table-meta"><span>${rows.length} rows</span><a href="${state.tab === "overview" ? "/teams" : `/teams?tab=${state.tab}`}">Clear filters</a></div>
    <nav class="standings-tab-picker" aria-label="Column groups">${tabs}</nav>
    ${sides}
    ${rows.length ? table(rows, state, seasons) : '<p class="empty-note">No teams match these filters.</p>'}
  `);
};
