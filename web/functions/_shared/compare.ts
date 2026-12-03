// Side by side comparison of skaters, goalies or teams. Pure, so it can be tested with node.
import { escapeHtml } from "./layout.ts";
import { GOALIE_TABS, PACE, type Column, type Row } from "./stats.ts";
import { formatValue, seasonLabel } from "./table.ts";
import { GROUPS } from "./teamCard.ts";
import { TEAM_NAMES, teamColor } from "./teamColors.ts";

export const MAX = 5;
export const TYPES = { skaters: "Skaters", goalies: "Goalies", teams: "Teams" };
export type Type = keyof typeof TYPES;

/** id: player id or team abbrev. row: the season's values, undefined when the pick did not play. */
export type Item = { id: string; name: string; team: string; row?: Row };
export type Option = { id: string; name: string; label: string };

/** What was typed or chosen: an exact label or name, else the only name containing it. */
export function resolve(typed: string, options: Option[]): string | undefined {
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const want = plain(typed);
  if (!want) return;
  for (const match of [(o: Option) => plain(o.label) === want, (o: Option) => plain(o.name) === want, (o: Option) => plain(o.name).includes(want)]) {
    const found = options.filter(match);
    if (found.length) return found.length === 1 ? found[0].id : undefined;
  }
}

// fill: the bar's length 0-100 from the percentile or league rank, when there is one
type Cell = { value: number | null; text: string; note?: string; rank?: number; fill?: number };
type Metric = { group: string; label: string; cell: (row: Row) => Cell };

const num = (row: Row, key: string) => Number(row[key] ?? 0);
const none: Cell = { value: null, text: "–" };
const fixed = (value: number, digits = 2): Cell => ({ value, text: value.toFixed(digits) });
const per84 = (row: Row, key: string) => (num(row, "gp") ? (PACE * num(row, key)) / num(row, "gp") : 0);

const percentile = (row: Row, key: string) =>
  (num(row, "cmp_n") ? { note: `pct ${num(row, `pct_${key}`)}`, fill: num(row, `pct_${key}`) } : {});

// As on the player card: parts per 84 games, PP and PK only from a minute a game.
const part = (key: string, label: string, usage?: string): Metric => ({
  group: "Wins above replacement per 84 games", label,
  cell: (r) => (usage && num(r, usage) < 60 * num(r, "gp") ? none : { ...fixed(per84(r, key)), ...percentile(r, key) }),
});

const SKATER_METRICS: Metric[] = [
  { group: "Total", label: "WAR", cell: (r) => fixed(num(r, "war")) },
  // a defenseman's total percentile leaves finishing out, so it would not describe this value
  { group: "Total", label: "WAR/84", cell: (r) => ({ ...fixed(per84(r, "war")), ...(r.position === "D" ? {} : percentile(r, "war")) }) },
  part("ev_off", "EV offence"), part("ev_def", "EV defence"), part("pp_off", "Power play", "toi_pp"),
  part("pk_def", "Penalty kill", "toi_pk"), part("shoot", "Finishing"), part("pen", "Penalties"),
  ...([["g60", "Goals/60"], ["a160", "Primary assists/60"]] as const).map(([key, label]): Metric =>
    ({ group: "5on5 scoring", label, cell: (r) => ({ ...fixed(num(r, key)), ...percentile(r, key) }) })),
];

const fromColumn = (group: string, column: Column): Metric => ({
  group, label: column.label,
  cell: (r) => {
    const value = column.value(r, "total");
    return typeof value === "number" ? { value, text: formatValue(value, column.format, "total") } : none;
  },
});
const goalie = (tab: keyof typeof GOALIE_TABS, group: string, keys: string[]) =>
  GOALIE_TABS[tab].columns("for").filter((c) => keys.includes(c.key)).map((c) => fromColumn(group, c));

const GOALIE_METRICS: Metric[] = [
  { group: "Total", label: "WAR", cell: (r) => (r.war == null ? none : fixed(num(r, "war"))) },
  { group: "Total", label: "WAR/84", cell: (r) => (r.war == null ? none : fixed(per84(r, "war"))) },
  ...goalie("overview", "Shot stopping, all strengths", ["sv_pct", "gsax", "gsax60"]),
  ...goalie("danger", "By danger", GOALIE_TABS.danger.columns("for").map((c) => c.key).filter((k) => k !== "gp")),
];

// Which is best comes from the pipeline's rank. For goals against the bar is turned round: fewer is shorter.
const AGAINST = new Set(["ga5", "xga5", "pkga"]);
const ranked = (group: string, key: string, label: string, format: (v: number) => string): Metric => ({
  group, label,
  cell: (r) => {
    const rank = num(r, `r_${key}`);
    return rank ? { value: num(r, `c_${key}`), text: format(num(r, `c_${key}`)), note: `NHL ${rank}.`, rank, fill: ((AGAINST.has(key) ? rank : 33 - rank) / 32) * 100 } : none;
  },
});
const TEAM_METRICS: Metric[] = [
  ...GROUPS.flatMap(([group, metrics]) => metrics.map(([key, label, format]) => ranked(group, key, label, format))),
  { group: "Wins above replacement", label: "Team WAR", cell: (r) => (r.war == null ? none : fixed(num(r, "war"), 1)) },
];

const METRICS: Record<Type, Metric[]> = { skaters: SKATER_METRICS, goalies: GOALIE_METRICS, teams: TEAM_METRICS };

const query = (type: Type, season: number, ids: string[]) =>
  escapeHtml(`/compare?${new URLSearchParams([["type", type], ["season", String(season)], ...ids.map((id) => ["id", id])])}`);

function bars(type: Type, items: Item[]): string {
  const groups = new Map<string, string>();
  for (const metric of METRICS[type]) {
    const cells = items.map((i) => (i.row ? metric.cell(i.row) : none));
    const known = cells.filter((c) => c.value !== null);
    // One scale for the whole measure: percentiles or ranks only if every pick has one, else the values,
    // measured from zero or from the lowest negative one.
    const filled = known.every((c) => c.fill !== undefined);
    const low = Math.min(0, ...known.map((c) => c.value!));
    const span = Math.max(0, ...known.map((c) => c.value!)) - low;
    const width = (c: Cell) => Math.max(2, filled ? c.fill! : span ? ((c.value! - low) / span) * 100 : 0);
    const score = (c: Cell) => (c.value === null ? -Infinity : c.rank ? -c.rank : c.value);
    const best = Math.max(...cells.map(score));
    const rows = cells.map((c, i) => {
      const top = known.length > 1 && score(c) === best;
      const bar = c.value === null ? "" : `<span class="cmp-fill" style="width:${width(c).toFixed(1)}%"></span>`;
      return `<li class="cmp-row${top ? " best" : ""}"><span class="cmp-name">${escapeHtml(items[i].name)}</span>
        <span class="cmp-track" aria-hidden="true">${bar}</span>
        <span class="cmp-value">${top ? `<span title="Best of those compared">★</span> ` : ""}${c.text}</span><span class="cmp-note">${c.note ?? ""}</span></li>`;
    }).join("");
    groups.set(metric.group, `${groups.get(metric.group) ?? ""}<h3>${metric.label}</h3><ul class="cmp-rows">${rows}</ul>`);
  }
  return [...groups].map(([title, body]) => `<section class="stat-card"><h2>${title}</h2>${body}</section>`).join("");
}

export function compareView(type: Type, seasons: number[], season: number, items: Item[], options: Option[], missed = ""): string {
  const ids = items.map((i) => i.id);
  const tabs = Object.entries(TYPES).map(([key, label]) =>
    `<a class="filter-btn${key === type ? " active" : ""}" href="/compare?type=${key}&amp;season=${season}">${label}</a>`).join("");
  const picker = seasons.map((s) => `<a class="filter-btn${s === season ? " active" : ""}" href="${query(type, s, ids)}">${seasonLabel(s)}</a>`).join("");

  const free = options.filter((o) => !ids.includes(o.id));
  const input = type === "teams"
    ? `<select name="add" aria-label="Team">${free.map((o) => `<option value="${o.id}">${escapeHtml(o.name)}</option>`).join("")}</select>`
    : `<input type="search" name="add" aria-label="Player name" placeholder="Player name" maxlength="60" required list="player-names" autocomplete="off">
      <datalist id="player-names"></datalist>
      <template id="all-names">${free.map((o) => `<option value="${escapeHtml(o.label)}"></option>`).join("")}</template>`;
  const form = items.length < MAX
    ? `<form class="cmp-add" action="/compare"><input type="hidden" name="type" value="${type}"><input type="hidden" name="season" value="${season}">
      ${ids.map((id) => `<input type="hidden" name="id" value="${id}">`).join("")}${input}<button class="filter-btn">Add</button></form>`
    : `<p class="card-note">${MAX} is the most. Remove one to add another.</p>`;

  const cards = items.map((item) => {
    const link = type === "teams" ? `/team/${item.id}` : `/player/${item.id}`;
    const gp = item.row ? `${num(item.row, "gp")} games` : "No games this season";
    return `<li class="stat-card" style="--team:${teamColor(item.team)}">
      <img src="https://assets.nhle.com/logos/nhl/svg/${escapeHtml(item.team)}_light.svg" alt="${escapeHtml(TEAM_NAMES[item.team] ?? item.team)}" width="40" height="40">
      <a href="${link}?season=${season}">${escapeHtml(item.name)}</a><span class="card-note">${gp}</span>
      <a class="cmp-remove" href="${query(type, season, ids.filter((id) => id !== item.id))}" aria-label="Remove ${escapeHtml(item.name)}">Remove</a></li>`;
  }).join("");

  const note = type === "teams"
    ? "Bars follow the NHL rank, longer is better; for goals against a shorter bar is better. Team WAR bars follow the value."
    : type === "goalies" ? "Bars compare the picks with each other; the lowest negative value is the shortest."
    : "Bars show the percentile within the player's own group, forwards or defensemen, so across groups the longest bar may not have the star. Where a percentile is missing they follow the values. A dash for power play or penalty kill: under a minute a game.";

  return `<div class="page-header"><h1>Compare</h1></div>
    <nav class="season-picker" aria-label="What to compare">${tabs}</nav>
    <nav class="season-picker" aria-label="Season">${picker}</nav>
    ${form}
    ${missed ? `<p class="empty-note" role="alert">No single match for “${escapeHtml(missed)}”. Pick a name from the suggestions.</p>` : ""}
    ${items.length ? `<ul class="cmp-cards">${cards}</ul>${bars(type, items)}<p class="card-note">★ marks the best of those compared. ${note}</p>`
      : `<p class="empty-note">Add up to ${MAX} ${TYPES[type].toLowerCase()} to compare.</p>`}`;
}
