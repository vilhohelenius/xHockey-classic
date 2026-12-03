import { page } from "../_shared/layout.ts";
import { playerCard } from "../_shared/playerCard.ts";
import type { Row } from "../_shared/stats.ts";

export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({ request, env, params }) => {
  const missing = () => new Response(page(request, "Player", "players", `<p class="empty-note">Player not found.</p>`).body,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  const id = String(params.id);
  if (!/^\d+$/.test(id)) return missing();
  // Each season is a primary key lookup; the recursive part jumps along the key like on the table pages.
  const stored = (await env.DB.prepare(`WITH RECURSIVE s(season) AS (
      SELECT MAX(season) FROM war_rows
      UNION ALL SELECT (SELECT MAX(season) FROM war_rows WHERE season < s.season) FROM s WHERE season IS NOT NULL
    ) SELECT w.season, id, name, team, headshot, position, gp, json_extract(data, '$.all') AS stats
      FROM s CROSS JOIN war_rows w ON w.season = s.season AND w."window" = 'season' AND w.id = ?
      ORDER BY w.season DESC`).bind(Number(id)).all<Row>()).results;
  if (!stored.length) return missing();
  const rows: Row[] = stored.map(({ stats, ...row }) => ({ ...row, ...JSON.parse(String(stats)) }));
  const asked = Number(new URL(request.url).searchParams.get("season"));
  const found = rows.find((r) => r.season === asked);
  const row = found ?? rows[0];
  const goalie = row.position === "G"
    ? await env.DB.prepare(`SELECT gp, json_extract(data, '$.all') AS stats FROM goalie_rows WHERE season = ? AND "window" = 'season' AND id = ?`)
        .bind(row.season, Number(id)).first<Row>()
    : null;
  return page(request, "Player card", "players",
    playerCard(rows, found ? Number(row.season) : 0, goalie ? { gp: goalie.gp, ...JSON.parse(String(goalie.stats)) } : undefined));
};
