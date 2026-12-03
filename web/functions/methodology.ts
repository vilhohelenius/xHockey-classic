import { page } from "./_shared/layout.ts";

const section = (title: string, body: string) => `<section class="stat-card"><h2>${title}</h2>${body}</section>`;
const list = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

export const onRequestGet: PagesFunction = ({ request }) =>
  page(request, "Methodology", "glossary", `
    <div class="page-header"><h1>WAR and RAPM</h1><p class="subtitle">How the numbers on the WAR tabs are estimated. They are estimates with large errors, not measurements.</p></div>
    ${section("Expected goals", `<p>Every unblocked shot attempt gets a goal probability from the <a href="https://github.com/vilhohelenius/xGoalBoost">xGoalBoost</a> models. All ratings below are built on it.</p>`)}
    ${section("RAPM", `<p>Regularized adjusted plus-minus splits each season into stints, periods in which the players on the ice and the score stay the same. A ridge regression estimates each skater's effect on expected goals for and against per 60 minutes, adjusting for teammates, opponents, zone of the faceoff, score, home ice, skaters on the ice, penalties just expired and back-to-back games. Even strength (5on5, 4on4, 3on3 with both goalies in), power play offence and penalty kill defence are rated separately. Each season starts from a prior based on the player's previous season.</p>`)}
    ${section("Wins above replacement", `<p>Six parts, first in goals above average:</p>${list([
      "Even strength offence and defence, power play offence, penalty kill defence: RAPM times ice time.",
      "Penalties: drawn minus taken against the position's average, valued by how much power plays score.",
      "Shooting: goals minus the player's own expected goals, separately at even strength, power play and short handed.",
      "Goalies: expected goals against minus goals allowed.",
    ])}<p>Replacement level is what the players low in their team's ice time order do (for example forwards below the 13th and defensemen below the 7th at even strength; goalies third or lower by games), pooled over up to three seasons. Goals become wins with a Pythagorean exponent of 2.022: one win costs 4g/2.022 goals, where g is goals per team and game without empty net goals and shootouts.</p>`)}
    ${section("Limits", list([
      "The prior chain is only three seasons long, and the first season has no prior.",
      "The expected goal models were trained on the seasons shown, so those numbers look somewhat better than they would out of sample.",
      "Expected goals describe power plays poorly, and pre-shot movement is not seen, which underrates playmakers.",
      "Ridge regression shrinks effects towards zero, most for players with little ice time.",
      "No confidence intervals. Small differences between players mean nothing; penalty kill values repeat especially poorly.",
      "Goalie effects are not part of the skater regression. Faceoffs are not a part of WAR.",
      "A traded player counts for the latest team.",
      "A season in progress gives a partial total; WAR/82 is unstable early on.",
    ]))}
    ${section("Credit", `<p>The WAR approach follows the work published by Patrick Bacon (TopDownHockey). xHockey is not affiliated with HockeyStats.com, and its numbers are not comparable one to one with theirs.</p>`)}
  `);
