// Every column of the stat tables and its explanation, in one place.
// Header tooltips and the Glossary page both read from here.

export type Row = Record<string, number | string>;
export type View = "total" | "game" | "p60";
export type Side = "for" | "against";
export type Format = "int" | "count" | "num" | "pct" | "time";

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
  help: "Ice time in the selected strength (per game in the per game and per 60 views). Estimated from the time between play-by-play events, so it can be off by seconds per game.",
  value: (row, view) => (view === "total" ? n(row, "toi") : n(row, "gp") ? n(row, "toi") / n(row, "gp") : null),
};

const XG_HELP = "Expected goals: the summed probability that each unblocked shot attempt becomes a goal, from shot location, type and the events before it. Does not account for shooter or goalie skill.";
const CORSI = "all shot attempts, including missed and blocked ones";
const FENWICK = "unblocked shot attempts (shots on goal and misses)";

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

export const TEAM_TABS = {
  overview: { label: "Overview", sided: false, sort: "xgf_pct", columns: (_: Side) => OVERVIEW },
  chances: { label: "Chances", sided: true, sort: "high_xg", columns: chances },
  shooting: { label: "Shooting", sided: false, sort: "attempts_for", columns: (_: Side) => SHOOTING },
  outcomes: { label: "Outcomes", sided: true, sort: "created_xg", columns: outcomes },
  other: { label: "Other", sided: false, sort: "fo_pct", columns: (_: Side) => OTHER },
};
export type TeamTab = keyof typeof TEAM_TABS;
