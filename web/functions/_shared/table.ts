// URL parameters -> filter state, sorting and number formatting. Pure, so it can be tested with node.
import { TEAM_TABS, type Column, type Format, type Row, type Side, type TeamTab, type View } from "./stats.ts";

export const STRENGTHS = { all: "All strengths", "5on5": "5on5", ev: "Even strength", pp: "Power play", pk: "Penalty kill" };
export const WINDOWS = { season: "Season", l10: "L10", l20: "L20" };
export const VIEWS = { total: "Total", game: "Per game", p60: "Per 60" };

export interface State {
  season: number;
  strength: string;
  window: string;
  view: View;
  tab: TeamTab;
  side: Side;
  teams: string[];
  mingp: number;
  sort: string;
  dir: "asc" | "desc";
}

function pick<T extends string>(value: string | null, allowed: object, fallback: T): T {
  return value !== null && Object.hasOwn(allowed, value) ? (value as T) : fallback;
}

export function parseState(q: URLSearchParams, seasons: number[]): State {
  const tab = pick<TeamTab>(q.get("tab"), TEAM_TABS, "overview");
  const side = pick<Side>(q.get("side"), { for: 1, against: 1 }, "for");
  const columns = TEAM_TABS[tab].columns(side);
  // Sided tabs store sort keys without the side so For/Against keeps the same column.
  const fallbackSort = TEAM_TABS[tab].sided ? `${TEAM_TABS[tab].sort}_${side}` : TEAM_TABS[tab].sort;
  let sort = (q.get("sort") ?? "").replace(/_(for|against)$/, TEAM_TABS[tab].sided ? `_${side}` : "_$1");
  if (sort !== "name" && !columns.some((c) => c.key === sort)) sort = fallbackSort;
  const season = Number(q.get("season"));
  return {
    season: seasons.includes(season) ? season : seasons[0],
    strength: pick(q.get("strength"), STRENGTHS, "5on5"),
    window: pick(q.get("window"), WINDOWS, "season"),
    view: pick<View>(q.get("view"), VIEWS, "total"),
    tab,
    side,
    teams: q.getAll("team").filter((t) => /^[A-Z]{3}$/.test(t)),
    mingp: Math.max(0, Math.floor(Number(q.get("mingp")) || 0)),
    sort,
    dir: pick(q.get("dir"), { asc: 1, desc: 1 }, sort === "name" ? "asc" : "desc"),
  };
}

/** Query string for a state with some values changed. Defaults are left out to keep links short. */
export function href(state: State, change: Partial<State>, seasons: number[]): string {
  const next = { ...state, ...change };
  const base = parseState(new URLSearchParams({ tab: next.tab, side: next.side }), seasons);
  const q = new URLSearchParams();
  for (const key of ["season", "strength", "window", "view", "tab", "side", "mingp", "sort", "dir"] as const) {
    if (next[key] !== base[key] || (key === "tab" && next.tab !== "overview") || (key === "side" && next.side !== "for")) {
      q.set(key, String(next[key]));
    }
  }
  for (const team of next.teams) q.append("team", team);
  const text = q.toString();
  return text ? `?${text}` : "?";
}

export function sortRows(rows: Row[], column: Column | undefined, view: View, dir: "asc" | "desc"): Row[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const name = String(a.abbrev).localeCompare(String(b.abbrev));
    if (!column) return sign * name;
    const x = column.value(a, view);
    const y = column.value(b, view);
    if (x === null || y === null) return x === y ? name : x === null ? 1 : -1; // missing values last
    return sign * (x - y) || name;
  });
}

export function formatValue(value: number | null, format: Format, view: View): string {
  if (value === null) return "–";
  if (format === "count") return String(value); // never scaled by the view
  if (format === "pct") return value.toFixed(1);
  if (format === "time") {
    const s = Math.round(value);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  if (view !== "total") return value.toFixed(2);
  return format === "int" ? String(Math.round(value)) : value.toFixed(1);
}

export const seasonLabel = (season: number) => `${Math.floor(season / 10000)}-${String(season % 100).padStart(2, "0")}`;
