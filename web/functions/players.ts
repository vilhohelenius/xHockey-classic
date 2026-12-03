import { escapeHtml } from "./_shared/layout.ts";
import { SKATERS } from "./_shared/table.ts";
import { logo, playerName, tablePage } from "./_shared/tablePage.ts";

export const onRequestGet = tablePage({
  ...SKATERS,
  key: "players",
  title: "Players",
  nameLabel: "Player",
  table: "skater_rows",
  teamGames: true,
  team: (row) => String(row.team),
  nameCell: (row) =>
    `<span class="team-cell"><span title="${escapeHtml(String(row.team))}">${logo(escapeHtml(String(row.team)), 26)}<span class="sr-only">${escapeHtml(String(row.team))}</span></span><a href="/player/${Number(row.id)}">${playerName(String(row.name))}</a> <small>${escapeHtml(String(row.position))}</small></span>`,
});
