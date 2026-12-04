// Every column of the stat tables and its explanation, in one place.
// Header tooltips and the Glossary page both read from here.

export type Row = Record<string, number | string>;
export type View = "total" | "game" | "p60";
export type Side = "for" | "against";
export type Format = "int" | "count" | "num" | "pct" | "time" | "rate";

export interface Column {
  key: string;
  label: string;
  help: string;
  format: Format;
  value: (row: Row, view: View) => number | null;
}

const n = (row: Row, key: string) => Number(row[key] ?? 0);

/** A counting stat as a total, per game or per 60 minutes of the selected strength. */
function scaled(value: number, row: Row, view: View): number | null {
  if (view === "total") return value;
  const base = view === "game" ? n(row, "gp") : n(row, "toi") / 3600;
  return base > 0 ? value / base : null;
}

function count(key: string, label: string, help: string, format: Format = "int"): Column {
  return { key, label, help, format, value: (row, view) => scaled(n(row, key), row, view) };
}

const xg = (key: string, label: string, help: string) => count(key, label, help, "num");

/** Score and venue weights exist for 5on5 only, so other strengths show no value. */
function only5on5(column: Column): Column {
  return { ...column, value: (row, view) => (row.strength === "5on5" ? column.value(row, view) : null) };
}

/** a / (a + b) as a percentage. */
function share(key: string, label: string, help: string, a: string, b: string): Column {
  return {
    key, label, help, format: "pct",
    value: (row) => {
      const total = n(row, a) + n(row, b);
      return total > 0 ? (100 * n(row, a)) / total : null;
    },
  };
}

const GP: Column = { key: "gp", label: "GP", help: "Games played.", format: "count", value: (r) => n(r, "gp") };

const TOI: Column = {
  key: "toi", label: "TOI", format: "time",
  help: "Ice time in the selected strength (per game in the per game and per 60 views). From the NHL shift charts.",
  value: (row, view) => (view === "total" ? n(row, "toi") : n(row, "gp") ? n(row, "toi") / n(row, "gp") : null),
};

const XG_HELP = "Expected goals: the summed probability that each unblocked shot attempt becomes a goal, from shot location, type and the events before it. Does not account for shooter or goalie skill.";
const CORSI = "all shot attempts, including missed and blocked ones";
const FENWICK = "unblocked shot attempts (shots on goal and misses)";

/** Columns the overview's "Full list" links sort by. */
const POINTS: Column = { key: "pts", label: "PTS", help: "Standings points from all games of the window, whatever the strength filter.", format: "count",
  value: (r) => n(r, "pts") };
const GF_GAP: Column = { key: "gf_gap", label: "GF%-xGF%", help: "Goal share minus expected goal share. Large gaps tend to shrink.", format: "rate",
  value: (r) => { const goals = pctOf(r, "goals_for", "goals_against"), expected = pctOf(r, "xg_for", "xg_against"); return goals === null || expected === null ? null : goals - expected; } };
const PDO: Column = { key: "pdo", label: "PDO", help: "Shooting percentage plus save percentage, on shots on goal.", format: "rate",
  value: (r) => (n(r, "sog_for") && n(r, "sog_against") ? 100 * (n(r, "goals_for") / n(r, "sog_for") + 1 - n(r, "goals_against") / n(r, "sog_against")) : null) };

const OVERVIEW: Column[] = [
  GP,
  share("xgf_pct", "xGF%", `Share of expected goals: xGF / (xGF + xGA). ${XG_HELP}`, "xg_for", "xg_against"),
  share("cf_pct", "CF%", `Corsi for %: share of ${CORSI}.`, "attempts_for", "attempts_against"),
  share("ff_pct", "FF%", `Fenwick for %: share of ${FENWICK}.`, "unblocked_for", "unblocked_against"),
  count("goals_for", "GF", "Goals for. Shootouts are excluded."),
  count("goals_against", "GA", "Goals against. Shootouts are excluded."),
  share("gf_pct", "GF%", "Share of goals: GF / (GF + GA).", "goals_for", "goals_against"),
  xg("xg_for", "xGF", XG_HELP),
  xg("xg_against", "xGA", "Expected goals against: xG of the opponents' unblocked attempts."),
  POINTS, GF_GAP, PDO,
];

const DANGER = [
  ["high", "HD", "High danger: attempts with xG of at least 0.20."],
  ["med", "MD", "Medium danger: attempts with xG from 0.08 up to 0.20."],
  ["low", "LD", "Low danger: attempts with xG below 0.08."],
] as const;

function chances(side: Side): Column[] {
  const who = side === "for" ? "by the team" : "by its opponents";
  return [GP, ...DANGER.flatMap(([d, short, help]) => [
    count(`${d}_shots_${side}`, `${short} shots`, `${help} Unblocked attempts ${who}.`),
    count(`${d}_goals_${side}`, `${short} G`, `${help} Goals scored ${who}.`),
    xg(`${d}_xg_${side}`, `${short} xG`, `${help} Expected goals ${who}.`),
  ])];
}

const SHOOTING: Column[] = [
  GP,
  count("attempts_for", "Att", `Shot attempts: ${CORSI}.`),
  count("unblocked_for", "Unbl", `The team's ${FENWICK}.`),
  count("sog_for", "SOG", "Shots on goal (saves and goals)."),
  xg("x_on_goal_for", "xSOG", "Expected shots on goal: the modelled probability that each unblocked attempt hits the net."),
  count("missed_for", "Missed", "Attempts that missed the net."),
  count("blocked_for", "Blocked", "The team's attempts blocked by opponents."),
  xg("xg_for", "xGF", XG_HELP),
  { key: "gax", label: "G-xGF", help: "Goals for minus expected goals for.", format: "num", value: (r, view) => scaled(n(r, "goals_for") - n(r, "xg_for"), r, view) },
  xg("xg_flurry_for", "Flurry xGF", "xG with rebound sequences discounted: later shots in a flurry only count for the chance that no goal had been scored yet."),
  only5on5(xg("sv_xg_for", "SVA xGF", "Score and venue adjusted xG: weighted to remove the effect of leading, trailing and home ice. 5on5 only.")),
  only5on5(xg("sv_corsi_for", "SVA CF", "Score and venue adjusted shot attempts. 5on5 only.")),
  only5on5(xg("sv_fenwick_for", "SVA FF", "Score and venue adjusted unblocked attempts. 5on5 only.")),
];

function outcomes(side: Side): Column[] {
  const who = side === "for" ? "the team's" : "the opponents'";
  const pair = (key: string, label: string, what: string): Column[] => [
    count(`${key}_${side}`, label, `Actual: ${who} shot attempts that did not score and ${what}.`),
    xg(`x_${key}_${side}`, `x${label}`, `Expected number of ${who} attempts that ${what}, from the shot outcome model.`),
  ];
  return [
    GP,
    ...pair("rebound", "Reb", "led to another shot by the same team within 3 seconds"),
    ...pair("froze", "Froze", "were frozen by the goalie (no 1 second limit, unlike MoneyPuck)"),
    ...pair("stopped", "Stop", "ended in another stoppage"),
    ...pair("cont_in", "In zone", "were followed by play in the offensive zone (line changes are not checked)"),
    ...pair("cont_out", "Out zone", "were followed by play outside the offensive zone"),
    count(`rebound_shots_${side}`, "Reb shots", `Attempts by ${who} side that were themselves rebounds.`),
    xg(`x_rebound_xg_${side}`, "xReb xG", "Expected xG of the rebounds these shots create. This model is weak: treat single values as indicative."),
    xg(`created_xg_${side}`, "Created xG", "xG of non-rebound shots plus the expected xG of the rebounds all shots create. Indicative only."),
  ];
}

const OTHER: Column[] = [
  GP, TOI,
  share("fo_pct", "FO%", "Share of faceoffs won.", "faceoffs_won_for", "faceoffs_won_against"),
  count("hits_for", "Hits", "Hits delivered."),
  count("takeaways_for", "Take", "Takeaways. Recorded by hand and varies between arenas."),
  count("giveaways_for", "Give", "Giveaways. Can differ by a few percent from NHL.com team totals."),
  count("dzone_giveaways_for", "DZ give", "Giveaways in the team's own defensive zone."),
  count("blocked_against", "Blocks", "Opponents' shot attempts blocked by the team."),
  count("penalties_for", "Pen", "Penalties taken."),
  count("pim_for", "PIM", "Penalty minutes."),
];

/** Game Score covers all situations, so it is shown for "All strengths" only, always as a per game average. */
const GAME_SCORE: Column = {
  key: "gs", label: "GS/GP", format: "rate",
  help: "Average Game Score per game (Dom Luszczyszyn): one number summing goals, assists, shots, blocks, penalties, faceoffs and 5on5 shot attempts and goals; for goalies, saves and goals allowed. All strengths only.",
  value: (r) => (r.strength === "all" && n(r, "gp") > 0 ? n(r, "gs") / n(r, "gp") : null),
};

// Goalies. xG here is the goalie model's, on shots on goal; empty net shots have no goalie.
const GOALIE_XG = "Expected goals against from the goalie model: the summed goal probability of the shots on goal faced.";
const GSAX_HELP = "Goals saved above expected: xGA minus goals allowed. Positive is better than an average goalie facing the same shots.";

function savePct(key: string, label: string, help: string, shots: string, goals: string): Column {
  return { key, label, help, format: "pct", value: (r) => (n(r, shots) > 0 ? 100 * (1 - n(r, goals) / n(r, shots)) : null) };
}

function gsax(key: string, label: string, help: string, xga: string, goals: string): Column {
  return { key, label, help, format: "num", value: (r, view) => scaled(n(r, xga) - n(r, goals), r, view) };
}

const GOALIE_OVERVIEW: Column[] = [
  GP, TOI, GAME_SCORE,
  count("sog", "SA", "Shots on goal faced."),
  count("goals", "GA", "Goals allowed. Shootouts and empty net goals are excluded."),
  savePct("sv_pct", "SV%", "Save percentage: share of shots on goal stopped.", "sog", "goals"),
  xg("xga", "xGA", GOALIE_XG),
  gsax("gsax", "GSAx", GSAX_HELP, "xga", "gsax_goals"),
  {
    key: "gsax60", label: "GSAx/60", help: "Goals saved above expected per 60 minutes, whatever view is selected.", format: "rate",
    value: (r) => (n(r, "toi") > 0 ? ((n(r, "xga") - n(r, "gsax_goals")) * 3600) / n(r, "toi") : null),
  },
];

const GOALIE_DANGER: Column[] = [
  GP,
  ...DANGER.flatMap(([d, short]) => {
    const range = { high: "at least 0.20", med: "from 0.08 up to 0.20", low: "below 0.08" }[d];
    const what = `shots on goal with xG ${range}`;
    return [
      count(`${d}_shots`, `${short} SA`, `Faced ${what}.`),
      count(`${d}_goals`, `${short} GA`, `Goals allowed on ${what}.`),
      savePct(`${d}_sv_pct`, `${short} SV%`, `Save percentage on ${what}.`, `${d}_shots`, `${d}_goals`),
      gsax(`${d}_gsax`, `${short} GSAx`, `Goals saved above expected on ${what}.`, `${d}_xg`, `${d}_goals`),
    ];
  }),
];

const REBOUNDS: Column[] = [
  GP,
  count("unblocked", "Unbl", `Faced ${FENWICK}.`),
  count("rebound", "Reb", "Actual: attempts faced that did not score and led to another shot within 3 seconds. Lower is better."),
  xg("x_rebound", "xReb", "Expected rebounds from the shots faced, from the shot outcome model."),
  { key: "reb_control", label: "Reb +/-", help: "Rebounds allowed minus expected, per 100 unblocked attempts faced. Lower is better.", format: "rate",
    value: (r) => (n(r, "unblocked") ? (100 * (n(r, "rebound") - n(r, "x_rebound"))) / n(r, "unblocked") : null) },
  count("froze", "Froze", "Actual: attempts the goalie froze (no 1 second limit, unlike MoneyPuck)."),
  xg("x_froze", "xFroze", "Expected freezes from the shots faced, from the shot outcome model."),
  count("stopped", "Stop", "Attempts faced that ended in another stoppage."),
  count("cont_in", "In zone", "Attempts faced after which play stayed in the goalie's defensive zone."),
  count("cont_out", "Out zone", "Attempts faced after which play left the goalie's defensive zone."),
];

// Skaters.
const sum = (key: string, label: string, help: string, keys: string[], format: Format = "int"): Column =>
  ({ key, label, help, format, value: (r, view) => scaled(keys.reduce((total, k) => total + n(r, k), 0), r, view) });
const IXG = "Individual expected goals: the summed goal probability of the player's own unblocked attempts.";

const SKATER_OVERVIEW: Column[] = [
  GP, TOI, GAME_SCORE,
  count("goals", "G", "Goals. Shootouts are excluded."),
  sum("assists", "A", "Assists, primary and secondary.", ["a1", "a2"]),
  sum("points", "P", "Points: goals and assists.", ["goals", "a1", "a2"]),
  count("a1", "A1", "Primary assists."),
  count("a2", "A2", "Secondary assists."),
  count("sog", "SOG", "Shots on goal."),
  { key: "sh_pct", label: "S%", help: "Shooting percentage: goals per shot on goal.", format: "pct",
    value: (r) => (n(r, "sog") > 0 ? (100 * n(r, "goals")) / n(r, "sog") : null) },
  xg("xg", "ixG", IXG),
  gsax("gax", "G-ixG", "Goals minus individual expected goals. Positive means scoring more than an average shooter would from the same chances.", "goals", "xg"),
];

const SKATER_SHOOTING: Column[] = [
  GP,
  count("attempts", "iCF", `The player's ${CORSI}.`),
  count("unblocked", "iFF", `The player's ${FENWICK}.`),
  count("missed", "Missed", "Attempts that missed the net."),
  count("blocked", "Blocked", "The player's attempts that were blocked."),
  ...DANGER.flatMap(([d, short, help]) => [
    count(`${d}_shots`, `${short} shots`, `${help} The player's unblocked attempts.`),
    count(`${d}_goals`, `${short} G`, `${help} Goals scored.`),
  ]),
  count("rebound_shots", "Reb shots", "The player's attempts that were rebounds."),
  xg("created_xg", "Created xG", "xG of non-rebound shots plus the expected xG of the rebounds all shots create. Indicative only."),
];

const SKATER_OTHER: Column[] = [
  GP,
  share("fo_pct", "FO%", "Share of faceoffs won.", "faceoffs_won", "faceoffs_lost"),
  sum("faceoffs", "FO", "Faceoffs taken.", ["faceoffs_won", "faceoffs_lost"]),
  { key: "fo_pct_q", label: "FO% 5+", help: "Share of faceoffs won, only for players taking at least 5 per game played.", format: "pct",
    value: (r) => (n(r, "gp") && n(r, "faceoffs_won") + n(r, "faceoffs_lost") >= 5 * n(r, "gp") ? pctOf(r, "faceoffs_won", "faceoffs_lost") : null) },
  count("hits", "Hits", "Hits delivered."),
  count("blocks", "Blocks", "Opponents' shot attempts blocked."),
  count("takeaways", "Take", "Takeaways. Recorded by hand and varies between arenas."),
  count("giveaways", "Give", "Giveaways. Recorded by hand and varies between arenas."),
  count("penalties", "Pen", "Penalties taken."),
  count("penalties_drawn", "Drawn", "Penalties drawn."),
  count("pim", "PIM", "Penalty minutes."),
];

const ON = "while the player was on the ice";
const pctOf = (row: Row, a: string, b: string) => {
  const total = n(row, a) + n(row, b);
  return total > 0 ? (100 * n(row, a)) / total : null;
};
/** On-ice share minus the team's share in the same games without the player. */
function relative(key: string, label: string, what: string, stat: string): Column {
  return {
    key, label, format: "pct", help: `On-ice ${what} share minus the team's share in the same games with the player off the ice. Positive is better.`,
    value: (r) => {
      const on = pctOf(r, `on_${stat}_for`, `on_${stat}_against`);
      const off = pctOf(r, `off_${stat}_for`, `off_${stat}_against`);
      return on === null || off === null ? null : on - off;
    },
  };
}

const SKATER_ONICE: Column[] = [
  GP, TOI,
  share("on_xgf_pct", "xGF%", `Share of expected goals ${ON}.`, "on_xg_for", "on_xg_against"),
  share("on_cf_pct", "CF%", `Share of ${CORSI} ${ON}.`, "on_attempts_for", "on_attempts_against"),
  share("on_ff_pct", "FF%", `Share of ${FENWICK} ${ON}.`, "on_unblocked_for", "on_unblocked_against"),
  share("on_gf_pct", "GF%", `Share of goals ${ON}.`, "on_goals_for", "on_goals_against"),
  xg("on_xg_for", "xGF", `The team's expected goals ${ON}.`),
  xg("on_xg_against", "xGA", `Opponents' expected goals ${ON}.`),
  count("on_goals_for", "GF", `Goals for ${ON}.`),
  count("on_goals_against", "GA", `Goals against ${ON}.`),
];

const SKATER_IMPACT: Column[] = [
  GP, TOI,
  relative("rel_xg", "xGF% rel", "expected goals", "xg"),
  relative("rel_cf", "CF% rel", "shot attempt", "attempts"),
  relative("rel_gf", "GF% rel", "goal", "goals"),
  share("off_xgf_pct", "Off xGF%", "The team's expected goal share with the player off the ice.", "off_xg_for", "off_xg_against"),
  count("zs_o", "OZ starts", "Shifts that began with a faceoff in the offensive zone."),
  count("zs_n", "NZ starts", "Shifts that began with a faceoff in the neutral zone."),
  count("zs_d", "DZ starts", "Shifts that began with a faceoff in the defensive zone."),
  share("ozs_pct", "OZS%", "Offensive zone starts as a share of offensive and defensive zone starts.", "zs_o", "zs_d"),
];

export const PACE = 84; // games in a season from 2026-27, as in pipeline/cards.py
// Wins above replacement. Whole season and all strengths only: elsewhere the row is not rated.
const WAR_NOTE = " Whole season and All strengths only. See the methodology page.";
function rated(key: string, label: string, help: string, value = (r: Row) => n(r, key)): Column {
  return { key, label, help: help + WAR_NOTE, format: "rate", value: (r) => (r.strength === "all" && r.rated ? value(r) : null) };
}
const WAR = rated("war", "WAR", "Wins above replacement: the wins a player adds over a replacement level player, estimated by this site's model.");
const WAR82 = rated("war82", "WAR/84", "WAR scaled to 84 games, the schedule from 2026-27, in every season. Unstable after few games.", (r) => (n(r, "gp") ? (PACE * n(r, "war")) / n(r, "gp") : 0));
const PARTS = [
  ["ev_off", "EV Off", "Wins from even strength offence (RAPM times ice time)."],
  ["ev_def", "EV Def", "Wins from even strength defence (RAPM times ice time)."],
  ["pp_off", "PP", "Wins from power play offence."],
  ["pk_def", "PK", "Wins from penalty kill defence. The least repeatable part."],
  ["pen", "Pen", "Wins from penalties drawn minus taken, against the position's average."],
  ["shoot", "Shooting", "Wins from scoring above individual expected goals."],
] as const;

const SKATER_WAR: Column[] = [
  GP, TOI, WAR, WAR82,
  ...PARTS.map(([key, label, help]) => rated(key, label, help)),
  rated("rapm_off", "RAPM Off", "Regularized adjusted plus-minus: the player's effect on the team's expected goals per 60 at even strength, adjusted for teammates, opponents and context."),
  rated("rapm_def", "RAPM Def", "The player's effect on expected goals against per 60 at even strength, sign flipped so that positive is better."),
];

const GOALIE_WAR: Column[] = [
  GP, TOI, WAR, WAR82,
  rated("gaa_gsax", "Goals vs avg", "Goals saved above expected (xGA minus goals allowed), the input of goalie WAR."),
];

const TEAM_WAR: Column[] = [
  GP,
  rated("war", "WAR", "Sum of the WAR of the team's players. A traded player counts for the latest team."),
  rated("war_f", "Forwards", "WAR of the forwards."),
  rated("war_d", "Defense", "WAR of the defensemen."),
  rated("war_g", "Goalies", "WAR of the goalies."),
  ...PARTS.map(([key, label, help]) => rated(`war_${key}`, label, `${help} Skaters of the team.`)),
];

const WAR_TAB = { label: "WAR", sided: false, sort: "war", strength: "all", note: "WAR covers the whole season at all strengths." };

// Box WAR exists for every window, so for the last 10 and 20 games too, but only at all strengths.
const BOX_HELP = "An estimate of WAR from box score statistics, without on-ice numbers. Experimental. All strengths only. See the methodology page.";
const boxed = (key: string, label: string, value: (r: Row) => number): Column =>
  ({ key, label, help: BOX_HELP, format: "rate", value: (r) => (r.strength === "all" ? value(r) : null) });
const BOX_WAR: Column[] = [
  GP, TOI,
  boxed("box_war", "Box WAR", (r) => n(r, "box_war")),
  boxed("box_war82", "Box WAR/84", (r) => (n(r, "gp") ? (PACE * n(r, "box_war")) / n(r, "gp") : 0)),
];
const BOX_TAB = { label: "Box WAR", sided: false, sort: "box_war", strength: "all", anyWindow: true, columns: (_: Side) => BOX_WAR };
const SKATER_BOX_NOTE = "Experimental: WAR estimated from box score statistics. It sees defence poorly, especially for defensemen.";
const GOALIE_BOX_NOTE = "For goalies this is the WAR formula applied to the goals saved above expected in the chosen games.";

export const SKATER_TABS = {
  overview: { label: "Overview", sided: false, sort: "points", columns: (_: Side) => SKATER_OVERVIEW },
  shooting: { label: "Shooting", sided: false, sort: "attempts", columns: (_: Side) => SKATER_SHOOTING },
  onice: { label: "On-ice", sided: false, sort: "on_xgf_pct", columns: (_: Side) => SKATER_ONICE },
  impact: { label: "Impact & usage", sided: false, sort: "rel_xg", columns: (_: Side) => SKATER_IMPACT },
  other: { label: "Other", sided: false, sort: "hits", columns: (_: Side) => SKATER_OTHER },
  war: { ...WAR_TAB, extra: "war_rows", columns: (_: Side) => SKATER_WAR },
  box: { ...BOX_TAB, note: SKATER_BOX_NOTE },
};

const LINE_OVERVIEW: Column[] = [
  GP, TOI,
  share("xgf_pct", "xGF%", `Share of expected goals while the unit was on the ice at 5on5. ${XG_HELP}`, "xg_for", "xg_against"),
  share("cf_pct", "CF%", `Share of ${CORSI} while the unit was on the ice.`, "attempts_for", "attempts_against"),
  share("ff_pct", "FF%", `Share of ${FENWICK} while the unit was on the ice.`, "unblocked_for", "unblocked_against"),
  share("gf_pct", "GF%", "Share of goals while the unit was on the ice.", "goals_for", "goals_against"),
  xg("xg_for", "xGF", "The team's expected goals with the unit on the ice."),
  xg("xg_against", "xGA", "Opponents' expected goals with the unit on the ice."),
  count("goals_for", "GF", "Goals for with the unit on the ice."),
  count("goals_against", "GA", "Goals against with the unit on the ice."),
];

export const LINE_TABS = {
  overview: { label: "Overview", sided: false, sort: "xgf_pct", columns: (_: Side) => LINE_OVERVIEW },
};

export const GOALIE_TABS = {
  overview: { label: "Overview", sided: false, sort: "gsax", columns: (_: Side) => GOALIE_OVERVIEW },
  danger: { label: "Danger", sided: false, sort: "high_gsax", columns: (_: Side) => GOALIE_DANGER },
  rebounds: { label: "Rebounds & freeze", sided: false, sort: "froze", columns: (_: Side) => REBOUNDS },
  war: { ...WAR_TAB, extra: "war_rows", columns: (_: Side) => GOALIE_WAR },
  box: { ...BOX_TAB, note: GOALIE_BOX_NOTE },
};

export const TEAM_TABS = {
  overview: { label: "Overview", sided: false, sort: "xgf_pct", columns: (_: Side) => OVERVIEW },
  chances: { label: "Chances", sided: true, sort: "high_xg", columns: chances },
  shooting: { label: "Shooting", sided: false, sort: "attempts_for", columns: (_: Side) => SHOOTING },
  outcomes: { label: "Outcomes", sided: true, sort: "created_xg", columns: outcomes },
  other: { label: "Other", sided: false, sort: "fo_pct", columns: (_: Side) => OTHER },
  war: { ...WAR_TAB, columns: (_: Side) => TEAM_WAR },
};

export interface Tab {
  label: string;
  sided: boolean;
  sort: string;
  columns: (side: Side) => Column[];
  strength?: string; // the tab's default strength, when not the page's
  extra?: string; // a table of season values joined to the rows by id
  note?: string;
  anyWindow?: boolean; // opening the tab keeps the chosen window
}
