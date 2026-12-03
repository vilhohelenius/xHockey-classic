// The "for against" scatter: all teams (Teams > Chart) or one team's skaters (team page). Server drawn SVG;
// app.js only swaps the section on a filter change.
import { escapeHtml } from "./layout.ts";
import type { Row } from "./stats.ts";
import { seasonLabel } from "./table.ts";
import { teamColor, TEAM_NAMES } from "./teamColors.ts";

const GAMES = { season: "Season", l20: "Last 20", l10: "Last 10" };
const STRENGTH = { "5on5": "5on5", all: "All strengths", pp: "Power play", pk: "Penalty kill" };
const METRIC = { xg: "Expected goals", goals: "Goals", attempts: "Shot attempts" };
const ADJUST = { off: "Not adjusted", on: "Score and venue adjusted" };
const ADJUSTED_KEY: Record<string, string> = { xg: "sv_xg", attempts: "sv_corsi" };

export interface ChartState {
  games: keyof typeof GAMES;
  strength: keyof typeof STRENGTH;
  metric: keyof typeof METRIC;
  adjust: keyof typeof ADJUST;
  mintoi: number; // minutes, skaters only
  hl: string;
}

const pick = <T extends object>(map: T, value: string | null) =>
  (value && Object.hasOwn(map, value) ? value : Object.keys(map)[0]) as keyof T;
const special = (strength: string) => strength === "pp" || strength === "pk";
const minutes = (strength: string) => (special(strength) ? [0, 20, 40, 60] : [0, 100, 200, 300]);

export function chartState(q: URLSearchParams): ChartState {
  const games = pick(GAMES, q.get("games")), strength = pick(STRENGTH, q.get("strength"));
  const options = minutes(strength), asked = q.get("mintoi");
  // a short window starts without a limit: nobody would reach the season's
  const mintoi = asked !== null && options.includes(Number(asked)) ? Number(asked) : games === "season" ? options[1] : 0;
  return { games, strength, metric: pick(METRIC, q.get("metric")), adjust: pick(ADJUST, q.get("adjust")), mintoi, hl: (q.get("hl") ?? "").slice(0, 40) };
}

export interface Point { id: string; name: string; x: number; y: number; toi: number; gp: number; image: string }

/** Rates per 60 of the rows ({id, name, gp, image, stats: that strength's JSON}). Skaters use their on-ice sums. */
export function chartPoints(rows: Row[], state: ChartState, skaters: boolean): Point[] {
  const adjusted = !skaters && state.adjust === "on" && state.strength === "5on5" && ADJUSTED_KEY[state.metric];
  const stem = (skaters ? "on_" : "") + (adjusted || state.metric);
  return rows.flatMap((row) => {
    const stats = JSON.parse(String(row.stats ?? "{}"));
    const toi = Number(stats.toi ?? 0);
    if (!toi || (skaters && toi < state.mintoi * 60)) return [];
    const per60 = (side: string) => (Number(stats[`${stem}_${side}`] ?? 0) / toi) * 3600;
    return [{ id: String(row.id), name: String(row.name), x: per60("against"), y: per60("for"), toi, gp: Number(row.gp), image: String(row.image ?? "") }];
  });
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

export function plot(points: Point[], state: ChartState, season: number, team?: string, H = 340): string {
  if (!points.length) return `<p class="empty-note">No data with these filters.</p>`;
  const W = 360, left = 30, bottom = 32, top = 8, right = 8;
  const range = (key: "x" | "y") => {
    const values = points.map((p) => p[key]), lo = Math.min(...values), hi = Math.max(...values), pad = (hi - lo || 1) * 0.09;
    return [lo - pad, hi + pad];
  };
  const [x0, x1] = range("x"), [y0, y1] = range("y");
  const sx = (x: number) => +(left + ((x1 - x) / (x1 - x0)) * (W - left - right)).toFixed(1); // fewer against to the right
  const sy = (y: number) => +(top + ((y1 - y) / (y1 - y0)) * (H - top - bottom)).toFixed(1);
  const time = points.reduce((total, p) => total + p.toi, 0);
  const mean = (key: "x" | "y") => points.reduce((total, p) => total + p[key] * p.toi, 0) / time;
  const digits = x1 > 15 ? 0 : 1;
  const grid = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => {
    const x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
    return `<path class="ch-grid" d="M${left} ${sy(y)}H${W - right}"/><text x="${left - 4}" y="${sy(y) + 3}" text-anchor="end">${y.toFixed(digits)}</text><text x="${sx(x)}" y="${H - bottom + 12}" text-anchor="middle">${x.toFixed(digits)}</text>`;
  }).join("");
  const dots = [...points].sort((a, b) => Number(a.id === state.hl) - Number(b.id === state.hl)).map((p) => {
    const on = p.id === state.hl, size = (team ? 28 : 26) * (on ? 1.4 : 1), x = sx(p.x), y = sy(p.y);
    const at = `x="${(x - size / 2).toFixed(1)}" y="${(y - size / 2).toFixed(1)}" width="${size}" height="${size}"`;
    const picture = team
      ? `<circle class="ch-face" cx="${x}" cy="${y}" r="${size / 2}" stroke="${teamColor(team)}"/><image href="${escapeHtml(p.image)}" ${at} style="clip-path:circle(50%)"/>`
      : ["light", "dark"].map((theme) => `<image class="sc-logo-${theme}" href="https://assets.nhle.com/logos/nhl/svg/${p.id}_${theme}.svg" ${at}/>`).join("");
    const share = p.x + p.y ? `${((p.y / (p.x + p.y)) * 100).toFixed(1)}%` : "–";
    const name = team ? p.name : TEAM_NAMES[p.id] ?? p.id;
    const stats = [["For per 60", p.y.toFixed(2)], ["Against per 60", p.x.toFixed(2)], ["Share", share], ["Ice time a game", clock(p.toi / p.gp)]];
    const href = `/${team ? "player" : "team"}/${encodeURIComponent(p.id)}?season=${season}`;
    return `<g class="ch-point${state.hl && !on ? " ch-faded" : ""}" tabindex="0" role="button" data-name="${escapeHtml(name)}" data-stats="${stats.map((s) => s.join(": ")).join("|")}" data-href="${href}"><circle class="ch-ring" cx="${x}" cy="${y}" r="${size / 2 + 3}"/>${picture}<title>${escapeHtml(`${name}: ${stats.map((s) => s.join(" ")).join(", ")}`)}</title></g>`;
  }).join("");
  return `<div class="ch-wrap"><svg class="ch-plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="${METRIC[state.metric]} for and against per 60">${grid}
    <path class="ch-mean" d="M${sx(mean("x"))} ${top}V${H - bottom}M${left} ${sy(mean("y"))}H${W - right}"/>
    <text x="${W - right}" y="${top + 8}" text-anchor="end">Better both ways</text><text x="${left + 3}" y="${H - bottom - 4}">Worse both ways</text>
    <text x="${(W + left) / 2}" y="${H - 4}" text-anchor="middle">Against per 60 (fewer to the right)</text>
    <text transform="translate(8 ${(H - bottom) / 2}) rotate(-90)" text-anchor="middle">For per 60</text>${dots}</svg>
    <div class="ch-box" role="status" hidden><button type="button" class="ch-close" aria-label="Close">×</button><b></b><ul></ul><a class="filter-btn">${team ? "Player" : "Team"} page</a></div></div>
    <p class="card-note">Tap a point for its numbers. Dashed lines: average of the points shown.</p>`;
}

const select = (name: string, label: string, options: [string | number, string][], current: string | number) =>
  `<label>${label}<select name="${name}">${options.map(([v, text]) =>
    `<option value="${v}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(text)}</option>`).join("")}</select></label>`;

/** The swappable section. `team` set: that team's skaters; otherwise all teams, with their own season filter. */
export function chartSection(opts: { action: string; hidden: Record<string, string>; state: ChartState; points: Point[]; season: number; seasons?: number[]; team?: string }): string {
  const { state, points, team } = opts;
  const names = points.map((p): [string, string] => [p.id, team ? p.name : TEAM_NAMES[p.id] ?? p.id]).sort((a, b) => a[1].localeCompare(b[1]));
  return `<section class="ch" id="chart">
    <h2>${team ? "Skaters: for and against" : "For and against"}</h2>
    <form class="chart-filters" method="get" action="${opts.action}#chart">
      ${Object.entries(opts.hidden).map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(v)}">`).join("")}
      ${opts.seasons ? select("season", "Season", opts.seasons.map((s) => [s, seasonLabel(s)]), opts.season) : ""}
      ${select("games", "Games", Object.entries(GAMES), state.games)}
      ${select("strength", "Strength", Object.entries(STRENGTH), state.strength)}
      ${select("metric", "Metric", Object.entries(METRIC), state.metric)}
      ${team ? select("mintoi", "Min. ice time", minutes(state.strength).map((m) => [m, m ? `${m} min` : "All"]), state.mintoi)
        : select("adjust", "Adjustment (5on5)", Object.entries(ADJUST), state.adjust)}
      ${select("hl", "Highlight", [["", "None"], ...names], state.hl)}
      <button class="filter-btn chart-apply">Apply</button>
    </form>
    ${plot(points, state, opts.season, team)}
  </section>`;
}
