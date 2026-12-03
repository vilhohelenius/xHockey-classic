// Overview: highlight cards computed by pipeline/highlights.py.
import { escapeHtml, page } from "./_shared/layout.ts";
import { logo } from "./_shared/tablePage.ts";
import { teamColor } from "./_shared/teamColors.ts";

interface Highlight {
  section: string;
  card: number;
  title: string;
  description: string;
  link: string;
  team: string;
  name: string;
  value: string;
  detail: string;
  player?: number;
  through: string;
}

export const onRequestGet: PagesFunction<{ DB: D1Database }> = async ({ request, env }) => {
  const rows = (await env.DB.prepare("SELECT * FROM highlights ORDER BY card, position").all<Highlight>()).results;
  const renderCard = (card: number) => {
    const entries = rows.filter((r) => r.card === card);
    const { title, description, link } = entries[0];
    const items = entries.map((r) => `<li style="--team:${teamColor(r.team)}"><a href="/team/${escapeHtml(r.team)}" aria-label="${escapeHtml(r.team)} team card">${logo(escapeHtml(r.team), 30)}</a>
      <span class="hl-who"><b>${r.name === r.team ? `<a href="/team/${escapeHtml(r.team)}">${escapeHtml(r.name)}</a>` : r.player ? `<a href="/player/${Number(r.player)}">${escapeHtml(r.name)}</a>` : escapeHtml(r.name)}</b><small>${escapeHtml(r.detail)}</small></span>
      <span class="hl-value">${escapeHtml(r.value)}</span></li>`);
    return `<section class="stat-card hl-card"><h3><a href="${escapeHtml(link)}">${escapeHtml(title)}</a></h3><p>${escapeHtml(description)}</p><ol>${items.join("")}</ol></section>`;
  };
  const titles = [...new Set(rows.map((r) => r.section))];
  const anchor = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const jumps = titles.map((t) => `<a class="filter-btn" href="#${anchor(t)}">${escapeHtml(t)}</a>`).join("");
  const sections = titles.map((section) => {
    const cards = [...new Set(rows.filter((r) => r.section === section).map((r) => r.card))];
    return `<h2 class="hl-heading" id="${anchor(section)}">${escapeHtml(section)}</h2><div class="hl-grid">${cards.map(renderCard).join("")}</div>`;
  });
  const subtitle = rows.length ? `<p class="subtitle">Games through ${escapeHtml(rows[0].through)}</p>` : "";
  return page(request, "Overview", "overview", `
    <div class="page-header"><h1>Overview</h1>${subtitle}</div>
    ${jumps ? `<nav class="jump-links" aria-label="Sections">${jumps}</nav>` : ""}
    ${sections.join("") || '<p class="empty-note">No data yet.</p>'}
  `);
};
