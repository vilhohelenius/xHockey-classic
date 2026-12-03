import { escapeHtml, page } from "./_shared/layout.ts";
import { oddsView } from "./_shared/oddsPage.ts";
import type { Row } from "./_shared/stats.ts";
import { TEAMS } from "./_shared/table.ts";
import { logo, tablePage } from "./_shared/tablePage.ts";

const ODDS_TAB = "Playoff odds";

const teams = tablePage({
  ...TEAMS,
  key: "teams",
  extraTab: `<a class="standings-tab" href="/teams?tab=odds">${ODDS_TAB}</a>`,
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
  const tabs = Object.keys(TEAMS.tabs).map((tab) => `<a class="standings-tab" href="/teams${tab === "overview" ? "" : `?tab=${tab}`}">${TEAMS.tabs[tab].label}</a>`).join("");
  return page(request, "Playoff odds", "teams", `<div class="page-header"><h1>Teams</h1></div>
    <nav class="standings-tab-picker" aria-label="Column groups">${tabs}<a class="standings-tab active" href="/teams?tab=odds" aria-current="page">${ODDS_TAB}</a></nav>
    ${odds.size ? oddsView(odds, new Map(standings.map((r) => [String(r.abbrev), r]))) : `<p class="empty-note">No forecast yet.</p>`}`);
}

export const onRequestGet: PagesFunction<{ DB: D1Database }> = (context) =>
  new URL(context.request.url).searchParams.get("tab") === "odds" ? oddsPage(context.request, context.env.DB) : teams(context);
