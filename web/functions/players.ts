import { escapeHtml } from "./_shared/layout.ts";
import { SKATERS } from "./_shared/table.ts";
import { logo, playerName, tablePage } from "./_shared/tablePage.ts";

export const onRequestGet = tablePage({
  ...SKATERS,
  key: "players",
  title: "Players",
  nameLabel: "Player",
  sql: {
    seasons: "SELECT DISTINCT season FROM skater_stats ORDER BY season DESC",
    rows: 'SELECT * FROM skater_stats WHERE season = ? AND "window" = ? AND strength = ?',
    teamGames: `SELECT MAX(gp) AS gp FROM team_stats WHERE season = ? AND "window" = ? AND strength = 'all'`,
  },
  team: (row) => String(row.team),
  nameCell: (row) =>
    `<span class="team-cell"><span title="${escapeHtml(String(row.team))}">${logo(escapeHtml(String(row.team)), 26)}<span class="sr-only">${escapeHtml(String(row.team))}</span></span>${playerName(String(row.name))} <small>${escapeHtml(String(row.position))}</small></span>`,
});
