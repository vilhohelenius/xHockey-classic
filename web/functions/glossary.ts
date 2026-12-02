import { page } from "./_shared/layout.ts";
import { TEAM_TABS } from "./_shared/stats.ts";

export const onRequestGet: PagesFunction = ({ request }) => {
  const sections = Object.values(TEAM_TABS).map((tab) =>
    `<section class="stat-card"><h2>${tab.label}</h2><dl>${tab.columns("for").map((c) => `<dt>${c.label}</dt><dd>${c.help}</dd>`).join("")}</dl></section>`);
  return page(request, "Glossary", "glossary",
    `<div class="page-header"><h1>Glossary</h1><p class="subtitle">What each column measures. Sided tabs are described from the "For" side.</p></div>${sections.join("")}`);
};
