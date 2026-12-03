import { page } from "./_shared/layout.ts";
import { GOALIE_TABS, LINE_TABS, SKATER_TABS, TEAM_TABS, type Tab } from "./_shared/stats.ts";

export const onRequestGet: PagesFunction = ({ request }) => {
  const pages: [string, Record<string, Tab>][] = [["Teams", TEAM_TABS], ["Players", SKATER_TABS], ["Lines", LINE_TABS], ["Goalies", GOALIE_TABS]];
  const sections = pages.flatMap(([name, tabs]) => Object.values(tabs).map((tab) =>
    `<section class="stat-card"><h2>${name}: ${tab.label}</h2><dl>${tab.columns("for").map((c) => `<dt>${c.label}</dt><dd>${c.help}</dd>`).join("")}</dl></section>`));
  return page(request, "Glossary", "glossary",
    `<div class="page-header"><h1>Glossary</h1><p class="subtitle">What each column measures. Sided tabs are described from the "For" side. See also the <a href="/methodology">WAR and RAPM methodology</a>.</p></div>${sections.join("")}`);
};
