import { escapeHtml } from "./_shared/layout.ts";
import { TEAMS } from "./_shared/table.ts";
import { logo, tablePage } from "./_shared/tablePage.ts";

export const onRequestGet = tablePage({
  ...TEAMS,
  key: "teams",
  title: "Teams",
  nameLabel: "Team",
  table: "team_rows",
  team: (row) => String(row.abbrev),
  nameCell: (row) => {
    const abbrev = escapeHtml(String(row.abbrev));
    return `<span class="team-cell">${logo(abbrev, 26)}<a href="/team/${abbrev}">${abbrev}</a></span>`;
  },
});
