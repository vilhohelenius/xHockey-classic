import { page } from "../_shared/layout.ts";
import type { Row } from "../_shared/stats.ts";
import { teamCard, type Opponents } from "../_shared/teamCard.ts";
import { TEAM_NAMES, teamColor } from "../_shared/teamColors.ts";

export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({ request, env, params }) => {
  const missing = () => new Response(page(request, "Team", "teams", `<p class="empty-note">Team not found.</p>`).body,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  const abbrev = String(params.abbrev);
  if (!/^[A-Z]{3}$/.test(abbrev)) return missing();
  // abbrev is not in the key: this reads the season-window rows, 32 a season.
  const stored = (await env.DB.prepare(`WITH RECURSIVE s(season) AS (
      SELECT MAX(season) FROM team_rows
      UNION ALL SELECT (SELECT MAX(season) FROM team_rows WHERE season < s.season) FROM s WHERE season IS NOT NULL
    ) SELECT t.season, t."window" AS span, gp, json_extract(data, '$.all') AS stats
      FROM s CROSS JOIN team_rows t ON t.season = s.season AND t."window" IN ('season', 'l10') AND t.abbrev = ?
      ORDER BY t.season DESC`).bind(abbrev).all<Row>()).results;
  const rows: Row[] = stored.map(({ stats, ...row }) => ({ ...row, ...JSON.parse(String(stats ?? "{}")) }));
  const seasons = rows.filter((r) => r.span === "season").map((r) => Number(r.season));
  if (!seasons.length) return missing();
  const asked = Number(new URL(request.url).searchParams.get("season"));
  const selected = seasons.includes(asked) ? asked : seasons[0];
  const find = (span: string) => rows.find((r) => r.season === selected && r.span === span);
  // ponytail: reads the season's ~900 war_rows to filter by team; an index if the read quota ever gets close
  const players = (await env.DB.prepare(`SELECT id, name, position, gp, json_extract(data, '$.all.war') AS war,
        ${["ev_off", "ev_def", "pp_off", "pk_def", "pen", "shoot"].map((k) => `json_extract(data, '$.all.${k}') AS ${k}`).join(", ")}
      FROM war_rows WHERE season = ? AND "window" = 'season' AND team = ?`).bind(selected, abbrev).all<Row>()).results;
  // the forecast is of the running season only; the table is missing until the first update has fetched it
  const stored_odds = await env.DB.prepare("SELECT as_of, data FROM playoff_odds WHERE abbrev = ? AND season = ?")
    .bind(abbrev, selected).first<Row>().catch(() => null);
  const odds = stored_odds ? { as_of: stored_odds.as_of, ...JSON.parse(String(stored_odds.data)) } as Row : undefined;
  const against = odds ? await env.DB.prepare("SELECT data FROM playoff_opponents WHERE abbrev = ? AND season = ?")
    .bind(abbrev, selected).first<Row>().catch(() => null) : null;
  const opponents: Opponents = against ? JSON.parse(String(against.data)) : {};
  return page(request, `${TEAM_NAMES[abbrev] ?? abbrev} team card`, "teams",
    `<div class="team-card" style="--team:${teamColor(abbrev)}">${teamCard(abbrev, selected, seasons, find("season")!, find("l10"), players, odds, opponents)}</div>`);
};
