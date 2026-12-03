import { page } from "./_shared/layout.ts";
import { GOALIE_TABS, LINE_TABS, SKATER_TABS, TEAM_TABS, type Tab } from "./_shared/stats.ts";

const CARD_TERMS: [string, string][] = [
  ["Percentile", "Share of players at the same position (forwards or defensemen) with over 200 minutes at 5on5 that the player beats. The comparison group of a season in progress is the previous season's."],
  ["3-season weighted", "The three latest seasons, weighted 3, 2 and 1 from the newest, each times the games played (5on5 time for per 60 values and usage)."],
  ["WAR percentile", "Wins above replacement per 84 games, ranked. A defenseman's leaves finishing out."],
  ["EV offence, EV defence", "Even strength effect on expected goals for and against, adjusted for teammates and opponents."],
  ["Power play, Penalty kill", "Effect on power play offence and penalty kill defence. NA under a minute a game."],
  ["Finishing", "Goals scored above the expected goals of the player's own shots."],
  ["Penalties", "Penalties drawn minus taken, as goals."],
  ["5on5 goals/60, 1st assists/60", "Goals and primary assists per 60 minutes at 5on5."],
  ["Competition", "Average 5on5 ice time per game of the opposing skaters faced, weighted by shared time. Higher means tougher deployment, not better play."],
  ["Teammates", "The same for the skater's own linemates. Higher means playing with more used players."],
  ["Goalies", "Compared with goalies with at least 1500 minutes in net. A season in progress is held against the previous one."],
  ["Even strength, Penalty kill", "Goals saved above expected per 60 minutes in that state."],
  ["High, Medium, Low danger", "Goals saved above expected per shot of that danger."],
  ["Rebound control", "Rebounds given up below expected, per unblocked shot faced."],
  ["Quality starts", "Share of starts with more goals saved than expected. A start here is any game of 30 or more minutes."],
  ["Excellent starts, Bad starts avoided", "Share of starts 1.5 or more goals above expected, and share not 1.5 or more below it."],
  ["Consistency", "How little the goalie's goals saved per 60 vary from start to start."],
  ["Save % vs expected", "Share of shots on goal saved, and the share an average goalie would be expected to save on the same shots."],
  ["Projected points, Playoff odds, Season forecast", "From the Morning Hockey project's season simulation, the latest snapshot at the daily update. Indicative; not computed by xHockey."],
  ["Team card", "Tile colour is the league rank of 32; for the against columns rank 1 allows the least. The player table sums each part over the team; a traded player counts for the latest team."],
];
const CARD = `<section class="stat-card" id="card"><h2>Player card</h2><dl>${CARD_TERMS.map(([term, text]) => `<dt>${term}</dt><dd>${text}</dd>`).join("")}</dl></section>`;

export const onRequestGet: PagesFunction = ({ request }) => {
  const pages: [string, Record<string, Tab>][] = [["Teams", TEAM_TABS], ["Players", SKATER_TABS], ["Lines", LINE_TABS], ["Goalies", GOALIE_TABS]];
  const sections = pages.flatMap(([name, tabs]) => Object.values(tabs).map((tab) =>
    `<section class="stat-card"><h2>${name}: ${tab.label}</h2><dl>${tab.columns("for").map((c) => `<dt>${c.label}</dt><dd>${c.help}</dd>`).join("")}</dl></section>`));
  return page(request, "Glossary", "glossary",
    `<div class="page-header"><h1>Glossary</h1><p class="subtitle">What each column measures. Sided tabs are described from the "For" side. See also the <a href="/methodology">WAR and RAPM methodology</a>.</p></div>${CARD}${sections.join("")}`);
};
