// The summary cards of skaters and goalies: percentile tiles and two season charts. The same markup is read by
// app.js to draw the shareable image.
import { escapeHtml } from "./layout.ts";
import type { Row } from "./stats.ts";
import { seasonLabel } from "./table.ts";
import { TEAM_COLORS, TEAM_NAMES } from "./teamColors.ts";

const num = (row: Row, key: string) => Number(row[key] ?? 0);

const PERFORMANCE: [string, string][] = [
  ["ev_off", "EV offence"], ["ev_def", "EV defence"], ["pp_off", "Power play"], ["pk_def", "Penalty kill"],
  ["shoot", "Finishing"], ["pen", "Penalties"], ["g60", "5on5 goals/60"], ["a160", "5on5 1st assists/60"],
];
const USAGE_TILES: [string, string][] = [["comp", "Competition"], ["mates", "Teammates"]];
const SPECIAL: Record<string, string> = { pp_off: "toi_pp", pk_def: "toi_pk" };

/** A percentile, "NA" under a minute a game of the special team, "–" when there is none. */
export function percentileText(row: Row, key: string, prefix = "pct"): string {
  if (SPECIAL[key] && num(row, SPECIAL[key]) < 60 * num(row, "gp")) return "NA";
  const value = row[`${prefix}_${key}`];
  // the stored JSON leaves zeros out, so with a comparison a missing value is 0
  return num(row, "cmp_n") ? `${Number(value ?? 0)}%` : "–";
}

/** Gold above the middle, red below, the further the stronger. The number is always shown too. */
export function tile(label: string, text: string, coloured: boolean, p = parseInt(text, 10)): string {
  if (!coloured || Number.isNaN(p)) return `<div class="sc-tile"><span>${label}</span><b>${text}</b></div>`;
  const side = p >= 50 ? "hi" : "lo";
  return `<div class="sc-tile sc-${side}${p >= 80 ? " sc-strong" : ""}" style="--t:${Math.abs(p - 50) * 2}%"><span>${label}</span><b>${text}</b></div>`;
}

type Series = { label: string; style: "a" | "b" | "c"; value: (r: Row) => number | null };

const percentileSeries = (label: string, key: string, style: Series["style"]): Series =>
  ({ label, style, value: (r) => (num(r, "cmp_n") ? num(r, `pct_${key}`) : null) });

/** A line per series by season, oldest first; a season without a value leaves a gap. */
function chart(title: string, rows: Row[], series: Series[], [low, high]: number[] = [0, 100], unit = "%"): string {
  const years = [...rows].reverse();
  const x = (i: number) => (years.length === 1 ? 260 : 70 + (i * 380) / (years.length - 1));
  const y = (v: number) => 12 + ((high - v) * 170) / (high - low);
  const grid = [low, (low + high) / 2, high].map((v) => `<line x1="48" x2="476" y1="${y(v)}" y2="${y(v)}"/><text x="42" y="${y(v) + 5}" text-anchor="end">${v}${unit}</text>`);
  const lines = series.map((s) => {
    const points = years.map((r, i) => { const v = s.value(r); return v === null ? null : [x(i), y(v)]; }).filter((p) => p !== null);
    return `<polyline class="sc-${s.style}" points="${points.map((p) => p.join(",")).join(" ")}"/>` +
      points.map(([px, py]) => `<circle class="sc-${s.style}" cx="${px}" cy="${py}" r="3.5"/>`).join("");
  });
  const labels = years.map((r, i) => `<text x="${x(i)}" y="205" text-anchor="middle">${seasonLabel(num(r, "season"))}</text>`);
  const read = series.map((s) => `${s.label} ${years.map((r) => `${seasonLabel(num(r, "season"))} ${s.value(r)?.toFixed(unit === "%" && high === 100 ? 0 : 1) ?? "–"}`).join(", ")}`).join(". ");
  return `<figure class="sc-chart"><figcaption>${title}</figcaption>
    <svg viewBox="0 0 480 212" role="img" aria-label="${title}: ${read}">${grid.join("")}${lines.join("")}${labels.join("")}</svg>
    <ul class="sc-key">${series.map((s) => `<li class="sc-${s.style}">${s.label}</li>`).join("")}</ul></figure>`;
}

const per84 = (row: Row) => (num(row, "gp") ? ((84 * num(row, "war")) / num(row, "gp")).toFixed(2) : "–");

function hero(row: Row, three: boolean, label: string): string[][] {
  return [
    [label, percentileText(row, "war", three ? "pct3" : "pct")],
    ...(three ? [["3-season WAR/84", num(row, "war3").toFixed(2)], [`${seasonLabel(num(row, "season"))} WAR/84`, per84(row)]]
      : [["WAR/84", per84(row)], ["WAR", num(row, "war").toFixed(2)]]),
  ];
}

const tiles = (title: string, columns: number, body: string[], extra = "") =>
  `<h2>${title}</h2><div class="sc-tiles${extra}" data-cols="${columns}">${body.join("")}</div>`;

/** The frame both cards share: header, the page's season links, headline tiles, sections, charts, note. */
function frame(row: Row, three: boolean, facts: string[], nav: string, headline: string[][], body: string, note: string): string {
  const team = /^[A-Z]{3}$/.test(String(row.team)) ? String(row.team) : "";
  const season = seasonLabel(num(row, "season"));
  const mug = /\/mugs\/nhl\/(\d{8}\/[A-Z]{3}\/\d+\.png)$/.exec(String(row.headshot ?? ""))?.[1];
  const logo = (theme: string) => `<img class="sc-logo sc-logo-${theme}" src="https://assets.nhle.com/logos/nhl/svg/${team}_${theme}.svg" data-share="/img/logo/${team}_${theme}.svg" alt="" width="72" height="48">`;
  const name = escapeHtml(String(row.name));
  return `<article class="sc"${TEAM_COLORS[team] ? ` style="--team:${TEAM_COLORS[team]}"` : ""} data-file="${name} ${three ? "3-season" : season}">
    <header class="sc-head">
      ${row.headshot ? `<img class="sc-mug" src="${escapeHtml(String(row.headshot))}"${mug ? ` data-share="/img/mug/${mug}"` : ""} alt="" width="96" height="96">` : ""}
      <div class="sc-who"><h1>${name}</h1>
        <p>${escapeHtml(facts.filter(Boolean).join(" · "))}</p>
        <p>${escapeHtml(TEAM_NAMES[team] ?? team)} · ${three ? "3-season weighted" : `${season} · ${num(row, "gp")} games`}</p></div>
      ${team ? logo("light") + logo("dark") : ""}
    </header>
    ${nav}
    <div class="sc-hero">${headline.map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`).join("")}</div>
    ${body}
    <p class="sc-note">${note}</p>
  </article>
  <p class="sc-actions"><button type="button" class="filter-btn sc-share" hidden>Share image</button>
    <a href="/glossary#card">What these values mean</a></p>`;
}

/** Ice time behind the view: the season's, or all of the three seasons weighted. */
const played = (rows: Row[], row: Row, three: boolean, key: string) =>
  (three ? rows.slice(0, 3) : [row]).reduce((total, r) => total + num(r, key), 0);

const age = (row: Row) => (num(row, "age") ? `Age ${num(row, "age")}` : "Age –");

function comparison(row: Row, group: string, limit: string, under: boolean): string {
  const compared = num(row, "cmp_n");
  return compared
    ? `Percentile among ${compared} ${group} with ${limit}${row.cmp_season ? ` in ${seasonLabel(num(row, "cmp_season"))}` : ""}${under ? ". Under that limit: read with great care" : ""}`
    : `Too few players have ${limit.replace("+", "")} for a comparison yet.`;
}

/**
 * rows: war_rows values by season, newest first. row: the season shown. three: show the 3-season
 * weighted percentiles of the newest season instead. role: "1st line" etc. nav: the season links.
 */
export function skaterCard(rows: Row[], row: Row, three: boolean, role: string, nav = ""): string {
  const prefix = three ? "pct3" : "pct";
  const defense = row.position === "D";
  const body = tiles("Performance", 4, PERFORMANCE.map(([key, label]) => tile(label, percentileText(row, key, prefix), true))) +
    tiles("Usage context", 2, USAGE_TILES.map(([key, label]) => tile(label, percentileText(row, key, prefix), false)), " sc-usage") +
    `<div class="sc-charts">
      ${chart("WAR percentile by season", rows, [percentileSeries("WAR", "war", "a")])}
      ${chart("Off vs def vs finishing", rows, [percentileSeries("EV offence", "ev_off", "a"), percentileSeries("EV defence", "ev_def", "b"), percentileSeries("Finishing", "shoot", "c")])}
    </div>`;
  return frame(row, three, [String(row.position), age(row), role], nav,
    hero(row, three, defense ? "WAR percentile, no finishing" : "WAR percentile"), body,
    comparison(row, defense ? "defensemen" : "forwards", "200+ minutes at 5on5", played(rows, row, three, "toi_5v5") <= 12000));
}

const STOPPING: [string, string][] = [
  ["g_ev", "Even strength"], ["g_pk", "Penalty kill"], ["g_high", "High danger"],
  ["g_med", "Medium danger"], ["g_low", "Low danger"], ["g_reb", "Rebound control"],
];
const STARTS: [string, string][] = [
  ["g_quality", "Quality starts"], ["g_excellent", "Excellent starts"], ["g_bad", "Bad starts avoided"], ["g_steady", "Consistency"],
];

export function goalieCard(rows: Row[], row: Row, three: boolean, nav = ""): string {
  const prefix = three ? "pct3" : "pct";
  // no value to rank (no such shots, no starts): the rate is absent too
  const text = (key: string) => (num(row, "cmp_n") && !three && row[key] === undefined && row[`pct_${key}`] === undefined ? "–" : percentileText(row, key, prefix));
  const all = (key: string) => (r: Row) => (r[key] === undefined ? null : Number(r[key]));
  const saves = rows.flatMap((r) => [r.g_sv, r.g_xsv]).filter((v) => v !== undefined).map(Number);
  const range = saves.length ? [Math.floor(Math.min(...saves)) - 1, Math.min(100, Math.ceil(Math.max(...saves)) + 1)] : [85, 95];
  const body = tiles("Shot stopping", 3, STOPPING.map(([key, label]) => tile(label, text(key), true))) +
    tiles("Start by start", 4, STARTS.map(([key, label]) => tile(label, text(key), true))) +
    `<div class="sc-charts">
      ${chart("WAR/60 percentile", rows, [percentileSeries("WAR/60", "war", "a")])}
      ${chart("Save % vs expected", rows, [{ label: "Save %", style: "a", value: all("g_sv") }, { label: "Expected", style: "b", value: all("g_xsv") }], range, "")}
    </div>`;
  const rank = num(row, "role_rank");
  return frame(row, three, ["G", age(row), rank === 1 ? "Starter" : rank === 2 ? "Backup" : rank ? "Depth goalie" : ""], nav,
    hero(row, three, "WAR percentile"), body,
    comparison(row, "goalies", "1500+ minutes in net", played(rows, row, three, "toi") < 90000));
}
