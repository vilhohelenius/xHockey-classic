import { escapeHtml } from "./_shared/layout.ts";
import { LINES } from "./_shared/table.ts";
import { logo, tablePage } from "./_shared/tablePage.ts";

export const onRequestGet = tablePage({
  ...LINES,
  key: "lines",
  title: "Lines",
  nameLabel: "Players",
  table: "line_rows",
  team: (row) => String(row.team),
  nameCell: (row) =>
    `<span class="team-cell"><span title="${escapeHtml(String(row.team))}">${logo(escapeHtml(String(row.team)), 26)}<span class="sr-only">${escapeHtml(String(row.team))}</span></span><span>${escapeHtml(String(row.name))}</span></span>`,
});
