// Overview dashboard. The lists are computed by pipeline/highlights.py; the playoff race, the chart and the
// finishing table come from that season's 32 forecast and standings rows.
import { chartPoints, chartState, plot } from "./_shared/chart.ts";
import { CONFERENCES } from "./_shared/divisions.ts";
import { escapeHtml, page } from "./_shared/layout.ts";
import type { Row } from "./_shared/stats.ts";
import { teamColor, TEAM_NAMES } from "./_shared/teamColors.ts";

interface Highlight { title: string; link: string; team: string; name: string; value: string; detail: string; player?: number; headshot?: string; through: string }

const LEADERS: [string, [string, string][]][] = [
  ["Skaters", [["xG", "Most expected goals"], ["Game Score", "Best Game Score"], ["Last 10", "Best Game Score, last 10"], ["WAR", "Most WAR"], ["EV defence", "Best even strength defence"], ["RAPM", "Best RAPM"]]],
  ["Goalies", [["Above expected", "Goalies above expected"], ["Below expected", "Goalies below expected"], ["Rebounds", "Best rebound control"]]],
  ["Teams", [["Points", "Most points"], ["xG share", "Best expected goal share"], ["High danger", "Most high danger chances"], ["Power play", "Best power play"], ["Penalty kill", "Best penalty kill"]]],
];
const MORE = ["Points", "Goals", "Penalties drawn", "Hits", "Blocked shots", "Faceoffs", "PDO", "Rebound chances"];

const logo = (abbrev: string, size: number) => ["light", "dark"].map((theme) =>
  `<img class="sc-logo-${theme}" src="https://assets.nhle.com/logos/nhl/svg/${escapeHtml(abbrev)}_${theme}.svg" alt="" width="${size}" height="${size}" loading="lazy">`).join("");
const face = (r: Highlight, size: number) => r.headshot
  ? `<img class="ov-face" style="--team:${teamColor(r.team)}" src="${escapeHtml(r.headshot)}" alt="" width="${size}" height="${size}" loading="lazy">` : logo(r.team, size);
const who = (r: Highlight) => (r.player ? r.name : TEAM_NAMES[r.team] ?? r.team);
const url = (r: Highlight) => (r.player ? `/player/${Number(r.player)}` : `/team/${escapeHtml(r.team)}`);
const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;

const card = (title: string, note: string, body: string, css = "") =>
  `<section class="stat-card ov-card${css}"><h2>${title}</h2>${note ? `<p class="card-note">${note}</p>` : ""}${body}</section>`;
const more = (link: string, label = "Full list →") => `<a class="ov-more" href="${escapeHtml(link)}">${label}</a>`;

const item = (r: Highlight) => `<li style="--team:${teamColor(r.team)}">${logo(r.team, 28)}<span class="hl-who"><b><a href="${url(r)}">${escapeHtml(who(r))}</a></b><small>${escapeHtml(r.detail)}</small></span><span class="hl-value">${escapeHtml(r.value)}</span></li>`;

export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({ request, env }) => {
  const rows = (await env.DB.prepare("SELECT * FROM highlights ORDER BY card, position").all<Highlight>()).results;
  const heading = `<div class="page-header"><h1>Overview</h1>${rows.length ? `<p class="subtitle">Games through ${escapeHtml(rows[0].through)}</p>` : ""}</div>`;
  if (!rows.length) return page(request, "Overview", "overview", `${heading}<p class="empty-note">No data yet.</p>`);
  const lists = new Map<string, Highlight[]>();
  for (const r of rows) (lists.get(r.title) ?? lists.set(r.title, []).get(r.title)!).push(r);
  const list = (title: string) => lists.get(title) ?? [];
  const ranked = (items: Highlight[]) => `<ol class="ov-list">${items.map(item).join("")}</ol>`;

  const teams = (await env.DB.prepare(`SELECT abbrev, season, gp, json_extract(data, '$.all') AS every, json_extract(data, '$."5on5"') AS five
      FROM team_rows WHERE season = (SELECT MAX(season) FROM team_rows) AND "window" = 'season'`).all<Row>()).results;
  // The table appears with the first sync that reaches the forecast.
  const odds = new Map((await env.DB.prepare("SELECT abbrev, data FROM playoff_odds WHERE season = (SELECT MAX(season) FROM playoff_odds)")
    .all<Row>().then((r) => r.results).catch(() => [])).map((r) => [String(r.abbrev), Number(JSON.parse(String(r.data)).p_playoffs)]));

  const tiles = ([["Best team, 5on5", "Best expected goal share", "Expected goal share"], ["Best Game Score", "Best Game Score", "Per game"],
    ["Top goalie", "Goalies above expected", "Goals saved above expected"], ["Hottest, last 10", "Trending up", "Change in xG share"]] as const)
    .flatMap(([label, title, note]) => list(title).slice(0, 1).map((r) =>
      `<a class="ov-tile" style="--team:${teamColor(r.team)}" href="${url(r)}"><small>${label}</small><span class="ov-who">${face(r, 44)}<b>${escapeHtml(who(r))}</b></span><strong>${escapeHtml(r.value)}</strong><small>${note}</small></a>`)).join("");

  const leaders = LEADERS.map(([group, tabs]) => card(group, "Leaders this season.", `<div class="ov-tabs">${tabs.filter(([, title]) => lists.has(title)).map(([label, title], i) =>
    `<input type="radio" name="ov-${group}" id="ov-${group}-${i}"${i ? "" : " checked"}><label for="ov-${group}-${i}">${label}</label><div>${ranked(list(title).slice(0, 3))}${more(list(title)[0].link)}</div>`).join("")}</div>`)).join("");

  const people = (title: string) => `<div><h3>${title.split(" ")[0]}</h3><div class="ov-people">${list(title).slice(0, 4).map((r) =>
    `<a class="ov-person" href="${url(r)}">${face(r, 56)}<strong>${escapeHtml(r.value)}</strong><b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.detail)}</small></a>`).join("")}</div>${list(title).length ? more(list(title)[0].link) : ""}</div>`;
  const shooters = lists.has("Hot shooters") ? card("Shooters, hot and cold", "Goals minus individual expected goals.",
    `<div class="ov-two ov-wide">${people("Hot shooters")}${people("Cold shooters")}</div>`) : "";

  const finishing = teams.map((t) => {
    const s = JSON.parse(String(t.every ?? "{}"));
    return { abbrev: String(t.abbrev), goals: Number(s.goals_for ?? 0), xg: Number(s.xg_for ?? 0) };
  }).sort((a, b) => (b.goals - b.xg) - (a.goals - a.xg));
  const finishRows = (title: string, items: typeof finishing) => `<tbody><tr><th colspan="4">${title}</th></tr>${items.map((t) =>
    `<tr><td><a href="/team/${escapeHtml(t.abbrev)}">${logo(t.abbrev, 22)}${escapeHtml(TEAM_NAMES[t.abbrev] ?? t.abbrev)}</a></td><td>${t.goals}</td><td>${t.xg.toFixed(1)}</td><td><b>${signed(t.goals - t.xg)}</b></td></tr>`).join("")}</tbody>`;
  const finishCard = card("Team finishing", "Goals minus expected goals, all strengths.",
    `<table class="ov-table"><thead><tr><th>Team</th><th>Goals</th><th>Expected</th><th>Diff</th></tr></thead>${finishRows("Hot", finishing.slice(0, 5))}${finishRows("Cold", finishing.slice(-5).reverse())}</table>${more("/teams?strength=all&tab=shooting&sort=gax")}`);

  const trend = [...list("Trending up"), ...list("Trending down").slice().reverse()];
  const widest = Math.max(...trend.map((r) => Math.abs(Number(r.value))), 0.1);
  const trendCard = trend.length ? card("Risers and fallers", "Change in 5on5 xG share: last 10 games against the season.",
    `${trend.map((r) => `<a class="ov-div" href="${url(r)}">${logo(r.team, 22)}<span>${escapeHtml(who(r))}</span><i><u class="${Number(r.value) < 0 ? "neg" : "pos"}" style="width:${((50 * Math.abs(Number(r.value))) / widest).toFixed(1)}%"></u></i><em>${escapeHtml(r.value)}</em></a>`).join("")}${more(trend[0].link)}`) : "";

  const race = odds.size ? card("Playoff race", "Chance to make the playoffs.", `<div class="ov-two">${Object.entries(CONFERENCES).map(([name, divisions]) =>
    `<div><h3>${name}</h3>${Object.values(divisions).flat().filter((a) => odds.has(a)).sort((a, b) => odds.get(b)! - odds.get(a)!).map((a) => {
      const p = odds.get(a)!;
      const share = p > 0.99 && p < 1 ? ">99" : String(Math.round(100 * p));
      return `<a class="ov-bar" href="/team/${a}">${logo(a, 22)}<span>${a}</span><i><u style="width:${(100 * p).toFixed(0)}%;background:${teamColor(a)}"></u></i><em>${share}%</em></a>`;
    }).join("")}</div>`).join("")}</div>${more("/teams?tab=odds", "Full table →")}`) : "";

  const state = chartState(new URLSearchParams());
  const points = chartPoints(teams.map((t) => ({ id: t.abbrev, name: t.abbrev, gp: t.gp, stats: t.five })), state, false);
  const gaps = ["Results ahead of play", "Play ahead of results"].map((t) => `<div><h3>${t}</h3>${ranked(list(t))}${list(t).length ? more(list(t)[0].link) : ""}</div>`).join("");
  const chart = card("For and against", "5on5 expected goals per 60.",
    `${plot(points, state, Number(teams[0]?.season), undefined, 180)}${more("/teams?tab=chart", "Full chart →")}<div class="ov-two">${gaps}</div>`);

  const extra = MORE.filter((title) => lists.has(title)).map((title) => card(title, "", `${ranked(list(title))}${more(list(title)[0].link)}`)).join("");
  const jumps = [["leaders", "Leaders"], ["finishing", "Finishing"], ["race", "Playoff race"], ["more", "More"]]
    .map(([id, label]) => `<a href="#${id}">${label}</a>`).join("");

  return page(request, "Overview", "overview", `
    ${heading}
    <nav class="ov-jump" aria-label="Sections">${jumps}</nav>
    <div class="ov-tiles">${tiles}</div>
    <div class="ov-grid ov-three" id="leaders">${leaders}</div>
    ${shooters}
    <div class="ov-grid" id="finishing">${finishCard}${trendCard}</div>
    <div class="ov-grid ov-stretch" id="race">${race}${chart}</div>
    <div class="ov-grid ov-four" id="more">${extra}</div>
  `);
};
