import { escapeHtml } from "./_shared/layout.ts";
import { TEAMS } from "./_shared/table.ts";
import { logo, tablePage } from "./_shared/tablePage.ts";

export const onRequestGet = tablePage({
  ...TEAMS,
  key: "teams",
  title: "Teams",
  nameLabel: "Team",
  sql: {
    seasons: "SELECT DISTINCT season FROM team_stats ORDER BY season DESC",
    rows: 'SELECT * FROM team_stats WHERE season = ? AND "window" = ? AND strength = ?',
  },
  team: (row) => String(row.abbrev),
  nameCell: (row) => {
    const abbrev = escapeHtml(String(row.abbrev));
    return `<span class="team-cell">${logo(abbrev, 26)}${abbrev}</span>`;
  },
});
