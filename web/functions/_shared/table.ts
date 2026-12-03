// URL parameters -> filter state, sorting and number formatting. Pure, so it can be tested with node.
import { GOALIE_TABS, LINE_TABS, SKATER_TABS, TEAM_TABS, type Column, type Format, type Row, type Side, type Tab, type View } from "./stats.ts";

export const STRENGTHS = { all: "All strengths", "5on5": "5on5", ev: "Even strength", pp: "Power play", pk: "Penalty kill" };
export const WINDOWS = { season: "Season", l10: "L10", l20: "L20" };
export const VIEWS = { total: "Total", game: "Per game", p60: "Per 60" };
export const POSITIONS = { all: "All positions", F: "Forwards", C: "Centers", L: "Left wings", R: "Right wings", D: "Defensemen" };

/** What differs between the stat pages. */
export interface Spec {
  tabs: Record<string, Tab>;
  strength: string;
  skaters?: boolean; // position and name filters
  positions?: Record<string, string>; // choices of the position filter, the first is the default
  fixed?: boolean; // only the page's strength and the whole season are stored
}

export const SKATERS: Spec = { tabs: SKATER_TABS, strength: "all", skaters: true, positions: POSITIONS };
export const LINES: Spec = { tabs: LINE_TABS, strength: "5on5", skaters: true, positions: { F: "Forward lines", D: "Defense pairs" }, fixed: true };
export const TEAMS: Spec = { tabs: TEAM_TABS, strength: "5on5" };
export const GOALIES: Spec = { tabs: GOALIE_TABS, strength: "all" };

export interface State {
  spec: Spec;
  season: number;
  strength: string;
  window: string;
  view: View;
  tab: string;
  side: Side;
  teams: string[];
  pos: string;
  q: string;
  mingp: number | null; // null = the page's default
  sort: string;
  dir: "asc" | "desc";
}

function pick<T extends string>(value: string | null, allowed: object, fallback: T): T {
  return value !== null && Object.hasOwn(allowed, value) ? (value as T) : fallback;
}

export function parseState(q: URLSearchParams, seasons: number[], spec: Spec = TEAMS): State {
  const tab = pick(q.get("tab"), spec.tabs, "overview");
  const side = pick<Side>(q.get("side"), { for: 1, against: 1 }, "for");
  const { sided, sort: defaultSort, columns: columnsFor } = spec.tabs[tab];
  const columns = columnsFor(side);
  const strength = spec.tabs[tab].strength ?? spec.strength;
  // Sided tabs store sort keys without the side so For/Against keeps the same column.
  const fallbackSort = sided ? `${defaultSort}_${side}` : defaultSort;
  let sort = (q.get("sort") ?? "").replace(/_(for|against)$/, sided ? `_${side}` : "_$1");
  if (sort !== "name" && !columns.some((c) => c.key === sort)) sort = fallbackSort;
  const season = Number(q.get("season"));
  const mingp = q.get("mingp");
  return {
    spec,
    season: seasons.includes(season) ? season : seasons[0],
    strength: spec.fixed ? spec.strength : pick(q.get("strength"), STRENGTHS, strength),
    window: spec.fixed ? "season" : pick(q.get("window"), WINDOWS, "season"),
    view: pick<View>(q.get("view"), VIEWS, "total"),
    tab,
    side,
    pos: spec.positions ? pick(q.get("pos"), spec.positions, Object.keys(spec.positions)[0]) : "all",
    q: spec.skaters ? (q.get("q") ?? "").trim().slice(0, 40) : "",
    teams: q.getAll("team").filter((t) => /^[A-Z]{3}$/.test(t)),
    mingp: mingp ? Math.max(0, Math.floor(Number(mingp) || 0)) : null,
    sort,
    dir: pick(q.get("dir"), { asc: 1, desc: 1 }, sort === "name" ? "asc" : "desc"),
  };
}

/** Query string for a state with some values changed. Defaults are left out to keep links short. */
export function href(state: State, change: Partial<State>, seasons: number[]): string {
  const next = { ...state, ...change };
  const base = parseState(new URLSearchParams({ tab: next.tab, side: next.side }), seasons, next.spec);
  const q = new URLSearchParams();
  for (const key of ["season", "strength", "window", "view", "tab", "side", "pos", "q", "mingp", "sort", "dir"] as const) {
    if (next[key] !== base[key] || (key === "tab" && next.tab !== "overview") || (key === "side" && next.side !== "for")) {
      q.set(key, String(next[key]));
    }
  }
  for (const team of next.teams) q.append("team", team);
  const text = q.toString();
  return text ? `?${text}` : "?";
}

/** The full names a row can be found by: a player's own, or each of a line's. */
export function searchNames(row: Row): string[] {
  return row.players ? String(row.players).split("|").map((p) => p.slice(p.indexOf(":") + 1)) : [String(row.name)];
}

/** Position (F = any forward) and case and accent insensitive name search. */
export function matches(row: Row, state: State): boolean {
  const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const position = String(row.position);
  if (state.pos !== "all" && !(state.pos === "F" ? "CLRF".includes(position) : position === state.pos)) return false;
  return !state.q || searchNames(row).some((name) => plain(name).includes(plain(state.q)));
}

/** "Connor McDavid" -> "C. McDavid" for narrow screens. Dotted initials such as "J.T." stay. */
export function shortName(name: string): string {
  const [first, ...rest] = name.split(" ");
  return rest.length ? `${first.includes(".") ? first : `${first[0]}.`} ${rest.join(" ")}` : name;
}

export function sortRows(rows: Row[], column: Column | undefined, view: View, dir: "asc" | "desc"): Row[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const name = String(a.name ?? a.abbrev).localeCompare(String(b.name ?? b.abbrev));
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
  if (format === "rate") return value.toFixed(2);
  if (view !== "total") return value.toFixed(2);
  return format === "int" ? String(Math.round(value)) : value.toFixed(1);
}

export const seasonLabel = (season: number) => `${Math.floor(season / 10000)}-${String(season % 100).padStart(2, "0")}`;
