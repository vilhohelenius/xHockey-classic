import { chartPoints, chartSection, chartState } from "./_shared/chart.ts";
import { escapeHtml, page } from "./_shared/layout.ts";
import { oddsView } from "./_shared/oddsPage.ts";
import type { Row } from "./_shared/stats.ts";
import { TEAMS } from "./_shared/table.ts";
import { logo, tablePage } from "./_shared/tablePage.ts";

const VIEWS: Record<string, string> = { odds: "Playoff odds", chart: "Chart" };
const viewTabs = (active = "") => Object.entries(VIEWS).map(([tab, label]) =>
  `<a class="standings-tab${tab === active ? ` active" aria-current="page` : ""}" href="/teams?tab=${tab}">${label}</a>`).join("");
const ownTabs = (active: string) => `<nav class="standings-tab-picker" aria-label="Column groups">${Object.keys(TEAMS.tabs)
  .map((tab) => `<a class="standings-tab" href="/teams${tab === "overview" ? "" : `?tab=${tab}`}">${TEAMS.tabs[tab].label}</a>`).join("")}${viewTabs(active)}</nav>`;

const teams = tablePage({
  ...TEAMS,
  key: "teams",
  extraTab: viewTabs(),
  title: "Teams",
  nameLabel: "Team",
  table: "team_rows",
  team: (row) => String(row.abbrev),
  nameCell: (row) => {
    const abbrev = escapeHtml(String(row.abbrev));
    return `<span class="team-cell">${logo(abbrev, 26)}<a href="/team/${abbrev}">${abbrev}</a></span>`;
  },
});

/** /teams?tab=odds: 32 forecast rows and that season's 32 standings rows. */
async function oddsPage(request: Request, db: D1Database): Promise<Response> {
  // The table appears with the first sync that reaches the forecast.
  const stored = await db.prepare("SELECT abbrev, season, as_of, data FROM playoff_odds WHERE season = (SELECT MAX(season) FROM playoff_odds)")
    .all<Row>().then((r) => r.results).catch(() => []);
  const standings = stored.length ? (await db.prepare(`SELECT abbrev, gp, json_extract(data, '$.all.pts') AS pts FROM team_rows WHERE season = ? AND "window" = 'season'`)
    .bind(stored[0].season).all<Row>()).results : [];
  const odds = new Map(stored.map(({ data, ...row }) => [String(row.abbrev), { ...row, ...JSON.parse(String(data)) } as Row]));
  return page(request, "Playoff odds", "teams", `<div class="page-header"><h1>Teams</h1></div>
    ${ownTabs("odds")}
    ${odds.size ? oddsView(odds, new Map(standings.map((r) => [String(r.abbrev), r]))) : `<p class="empty-note">No forecast yet.</p>`}`);
}

/** /teams?tab=chart: one season's 32 rows. `fragment` answers app.js with the section alone. */
async function chartPage(request: Request, db: D1Database): Promise<Response> {
  const q = new URL(request.url).searchParams, state = chartState(q);
  const seasons = (await db.prepare(`WITH RECURSIVE s(season) AS (
      SELECT MAX(season) FROM team_rows UNION ALL SELECT (SELECT MAX(season) FROM team_rows WHERE season < s.season) FROM s WHERE season IS NOT NULL
    ) SELECT season FROM s WHERE season IS NOT NULL`).all<Row>()).results.map((r) => Number(r.season));
  const season = seasons.includes(Number(q.get("season"))) ? Number(q.get("season")) : seasons[0];
  const rows = (await db.prepare(`SELECT abbrev AS id, abbrev AS name, gp, json_extract(data, ?) AS stats FROM team_rows WHERE season = ? AND "window" = ?`)
    .bind(`$."${state.strength}"`, season, state.games).all<Row>()).results;
  const section = chartSection({ action: "/teams", hidden: { tab: "chart" }, state, points: chartPoints(rows, state, false), season, seasons });
  if (q.has("fragment")) return new Response(section, { headers: { "content-type": "text/html; charset=utf-8" } });
  return page(request, "Team chart", "teams", `<div class="page-header"><h1>Teams</h1></div>${ownTabs("chart")}${section}`);
}

export const onRequestGet: PagesFunction<{ DB: D1Database }> = (context) => {
  const tab = new URL(context.request.url).searchParams.get("tab");
  return tab === "odds" ? oddsPage(context.request, context.env.DB) : tab === "chart" ? chartPage(context.request, context.env.DB) : teams(context);
};
