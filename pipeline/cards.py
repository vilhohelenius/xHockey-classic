"""Values the player cards show beside WAR: age, comparison percentiles and the multi-season average.

Computed here so the site only reads and renders them. See docs/decisions.md.
"""
import datetime as dt

import numpy as np
import pandas as pd

import war

PACE = 84  # games in a season from 2026-27; every season's rate is shown per this many
MIN_5V5 = 200 * 60  # seconds of 5on5 ice time to be in the comparison group
WEIGHTS = (3, 2, 1)  # this season and the two before, times games played
USAGE = ["comp", "mates"]  # how a skater is deployed, not how well they play
BY_5V5 = ["g60", "a160", *USAGE]  # rates, weighted by 5on5 time
PERCENTILES = ["war", *war.COMPONENTS, *BY_5V5]
GOALIE_MIN = 1500 * 60  # seconds in net to be in the goalies' comparison group
START_MIN = 30 * 60  # ponytail: an appearance this long counts as a start; the feed does not say who started
BIG_GAME = 1.5  # goals saved above expected that make a game excellent, or as far below, bad
DANGERS = ["high", "med", "low"]
# goalie percentile -> (rate column, the column that weights it over seasons); higher is always better
GOALIE = {"war": ("g_war60", "toi"), "g_ev": ("g_ev", "toi"), "g_pk": ("g_pk", "toi"),
          **{f"g_{d}": (f"g_{d}", "toi") for d in DANGERS}, "g_reb": ("g_reb", "toi"),
          **{f"g_{n}": (f"g_{n}", "g_starts") for n in ("quality", "excellent", "bad", "steady")}}
# NHL alignment; the same lists as web/functions/_shared/divisions.ts (tests/test_cards.py compares them)
DIVISIONS = ["BOS BUF DET FLA MTL OTT TBL TOR", "CAR CBJ NJD NYI NYR PHI PIT WSH",
             "CHI COL DAL MIN NSH STL UTA WPG", "ANA CGY EDM LAK SEA SJS VAN VGK"]
LOWER_IS_BETTER = {"ga5", "xga5", "pkga"}


def percentile(values, group):
    """Share (0-100) of the group that each value beats."""
    return np.searchsorted(np.sort(group), values, side="left") / len(group) * 100


def weighted_war(seasons):
    """WAR per 84 games over seasons given newest first as (war, games), recent ones weighted more."""
    total = sum(w * value for w, (value, _) in zip(WEIGHTS, seasons))
    games = sum(w * gp for w, (_, gp) in zip(WEIGHTS, seasons))
    return PACE * total / games if games else 0.0


def age_on(born, day):
    born = dt.date.fromisoformat(born)
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


def player(wins, skaters, earlier, births, year):
    """wins (war_rows) with the card columns added.

    skaters: season-window skater rows. earlier: {id: (war, gp)} of previous seasons, newest first.
    births: {id: "YYYY-MM-DD"}.
    """
    out = wins.set_index("id")
    opening = dt.date(year, 10, 1)
    out["age"] = [age_on(births[i], opening) if i in births else np.nan for i in out.index]
    out["war3"] = [weighted_war([(r.war, r.gp)] + [season.get(i, (0, 0)) for season in earlier]) for i, r in zip(out.index, out.itertuples())]
    five = skaters[skaters.strength == "5on5"].set_index("id").reindex(out.index)
    out["toi_5v5"] = five.toi.fillna(0)
    hours = five.toi.where(five.toi > 0) / 3600
    out["g60"] = (five.goals / hours).fillna(0)
    out["a160"] = (five.a1 / hours).fillna(0)
    out.loc[out.position == "G", ["toi_5v5", "g60", "a160"]] = np.nan
    return out.reset_index()[[*wins.columns, *(c for c in out.columns if c not in wins.columns)]]


def usage(stints, toi_per_game):
    """Per skater: the 5on5 ice time per game of the opponents (comp) and teammates (mates) they share the
    ice with, in seconds, averaged over their own 5on5 time. stints: rapm.game_stints rows (both teams')."""
    totals = {}
    five = stints[(stints.state == "ev") & (stints.off.str.len() == 5)]  # "ev" means both sides have as many
    for off, against, seconds in zip(five.off, five["def"], five.seconds):
        own = [toi_per_game.get(i, 0.0) for i in off]
        opponents = sum(toi_per_game.get(i, 0.0) for i in against) / 5
        for i, mine in zip(off, own):
            t = totals.setdefault(i, [0.0, 0.0, 0.0])
            t[0] += seconds * opponents
            t[1] += seconds * (sum(own) - mine) / 4
            t[2] += seconds
    return pd.DataFrame.from_dict({i: (c / n, m / n) for i, (c, m, n) in totals.items() if n},
                                  orient="index", columns=USAGE)


def goalie(wins, goalies, games):
    """Adds the goalie card's rates (g_*) to the goalie rows of wins, and their role_rank by games on the team.

    goalies: season-window goalie rows. games: per-game goalie rows (id, gameId, strength, stats).
    """
    columns = ["toi", "xga", "gsax_shots", "gsax_goals", "x_rebound", "rebound", "unblocked",
               *(f"{d}_{k}" for d in DANGERS for k in ("shots", "goals", "xg"))]
    by = {s: goalies[goalies.strength == s].set_index("id").reindex(columns=columns).fillna(0) for s in ("all", "ev", "pk")}
    total = by["all"]
    over = lambda a, b: a / b.where(b > 0)
    out = pd.DataFrame(index=total.index)
    for state in ("ev", "pk"):
        out[f"g_{state}"] = over((by[state].xga - by[state].gsax_goals) * 3600, by[state].toi).reindex(out.index)
    for d in DANGERS:
        out[f"g_{d}"] = over(total[f"{d}_xg"] - total[f"{d}_goals"], total[f"{d}_shots"])
    out["g_reb"] = over(total.x_rebound - total.rebound, total.unblocked)
    out["g_sv"] = 100 * (1 - over(total.gsax_goals, total.gsax_shots))
    out["g_xsv"] = 100 * (1 - over(total.xga, total.gsax_shots))

    one = games.reindex(columns=["id", "gameId", "toi", "xga", "gsax_goals"]).fillna(0)
    one = one.groupby(["id", "gameId"]).sum()
    one = one[one.toi >= START_MIN]
    saved = one.xga - one.gsax_goals
    starts = pd.DataFrame({"g_quality": saved > 0, "g_excellent": saved >= BIG_GAME, "g_bad": saved <= -BIG_GAME}) * 100.0
    starts = starts.groupby(level="id").mean()
    starts["g_bad"] = 100 - starts.g_bad  # share of starts that were not bad
    starts["g_steady"] = -(saved * 3600 / one.toi).groupby(level="id").std(ddof=0)  # less spread is better
    starts["g_starts"] = saved.groupby(level="id").size()
    out = out.join(starts)

    mine = wins.position == "G"
    ids = wins.id[mine]
    for column in out:
        wins.loc[mine, column] = ids.map(out[column])
    wins.loc[mine, "g_war60"] = wins.war[mine] * 3600 / wins.toi[mine].where(wins.toi[mine] > 0)
    wins.loc[mine, "role_rank"] = wins[mine].groupby("team").gp.rank(ascending=False, method="first")


def three_year(seasons):
    """Adds pct3_* to seasons[0] (war_rows, in place): percentiles of the multi-season weighted rates.

    seasons: war_rows newest first, at most three used. The comparison group is the one pct_* used,
    which cmp_season names.
    """
    wins = seasons[0]
    for defense in (True, False):
        def members(rows):
            return rows.position == "D" if defense else ~rows.position.isin(["D", "G"])

        mine = members(wins)
        if not mine.any() or "cmp_season" not in wins or wins.cmp_season[mine].isna().all():
            continue
        group = next(s for s in seasons if s.season.iloc[0] == wins.cmp_season[mine].iloc[0])
        compared = group.id[members(group) & (group.toi_5v5 > MIN_5V5)]
        for name in (n for n in PERCENTILES if n in wins):
            total, weight = pd.Series(dtype=float), pd.Series(dtype=float)
            for w, season in zip(WEIGHTS, seasons):
                rows = season.set_index("id")
                if name in BY_5V5:
                    size = rows.toi_5v5.fillna(0)
                    value = rows[name].fillna(0) * size
                else:
                    size = rows.gp
                    value = PACE * (rows[name] - (rows["shoot"] if name == "war" and defense else 0))
                total = total.add(w * value, fill_value=0)
                weight = weight.add(w * size, fill_value=0)
            rate = total / weight.where(weight > 0)
            wins.loc[mine, f"pct3_{name}"] = np.round(percentile(
                rate.reindex(wins.id[mine]).fillna(0).to_numpy(), rate.reindex(compared).fillna(0).to_numpy()))

    mine = wins.position == "G"
    if not mine.any() or "g_war60" not in wins or wins.cmp_season[mine].isna().all():
        return
    group = next(s for s in seasons if s.season.iloc[0] == wins.cmp_season[mine].iloc[0])
    compared = group.id[(group.position == "G") & (group.toi >= GOALIE_MIN)]
    for name, (column, size) in GOALIE.items():
        total, weight = pd.Series(dtype=float), pd.Series(dtype=float)
        for w, season in zip(WEIGHTS, seasons):
            rows = season[season.position == "G"].set_index("id").dropna(subset=[column])
            total = total.add(w * rows[column] * rows[size], fill_value=0)
            weight = weight.add(w * rows[size], fill_value=0)
        rate = total / weight.where(weight > 0)
        rank_goalies(wins, mine, name, rate, rate.reindex(compared), "pct3_")


def rank_goalies(wins, mine, name, rate, group, prefix):
    """rate: by player id. A goalie without the value (never faced such a shot, no start) gets no percentile."""
    values, group = rate.reindex(wins.id[mine]).to_numpy(float), group.dropna().to_numpy(float)
    if len(group):
        wins.loc[mine, f"{prefix}{name}"] = np.where(np.isnan(values), np.nan, np.round(percentile(values, group)))


def percentiles(wins, group):
    """Adds cmp_n, cmp_season and pct_* to wins (one season's war_rows, in place), compared with group's players.

    WAR and its parts are compared per 84 games, so that a season in progress can be held against a full one.
    A defenseman's total leaves finishing out, as HockeyStats' card does.
    """
    def rate(rows, name, defense):
        if name in BY_5V5:
            return rows[name]
        value = rows[name] - rows["shoot"] if name == "war" and defense else rows[name]
        return PACE * value / rows.gp

    for defense in (True, False):
        def members(rows):
            return rows.position == "D" if defense else ~rows.position.isin(["D", "G"])

        compared = group[members(group) & (group.toi_5v5 > MIN_5V5)]
        mine = members(wins)
        if len(compared) and mine.any():
            wins.loc[mine, "cmp_n"] = len(compared)
            wins.loc[mine, "cmp_season"] = compared.season.iloc[0]
            for name in (n for n in PERCENTILES if n in wins):
                wins.loc[mine, f"pct_{name}"] = np.round(percentile(rate(wins[mine], name, defense), rate(compared, name, defense)))

    mine = wins.position == "G"
    if "g_war60" not in wins or not mine.any():
        return
    compared = group[(group.position == "G") & (group.toi >= GOALIE_MIN)]
    if len(compared):
        wins.loc[mine, "cmp_n"] = len(compared)
        wins.loc[mine, "cmp_season"] = compared.season.iloc[0]
        for name, (column, _) in GOALIE.items():
            rank_goalies(wins, mine, name, wins[mine].set_index("id")[column], compared[column], "pct_")


def results(infos, games=None):
    """Standings numbers per team abbreviation, over each team's latest `games` games (None: all)."""
    played = {}
    for info in sorted(infos, key=lambda i: (i["date"], i["id"])):
        (a, scored_a), (b, scored_b) = info["score"].items()
        for team, own, other in ((a, scored_a, scored_b), (b, scored_b, scored_a)):
            won, end = own > other, info["end"]
            played.setdefault(info["abbrev"][team], []).append(
                (2 if won else int(end != "REG"), won and end == "REG", won and end != "SO", won))
    out = pd.DataFrame({team: np.sum(rows[-games:] if games else rows, axis=0) for team, rows in played.items()},
                       index=["pts", "rw", "row", "wins"]).T
    out["ptspct"] = 100 * out.pts / (2 * pd.Series({t: len(r[-games:] if games else r) for t, r in played.items()}))
    return out


def goalie_saves(goalie_games, infos, games=None):
    """Goals saved above expected per team abbreviation: its goalies' games, summed."""
    team_of = {(info["id"], r[0]): info["abbrev"][r[5]] for info in infos for r in info["roster"]}
    latest = {}
    for info in sorted(infos, key=lambda i: (i["date"], i["id"])):
        for abbrev in info["abbrev"].values():
            latest.setdefault(abbrev, []).append(info["id"])
    picked = {(g, team) for team, ids in latest.items() for g in (ids[-games:] if games else ids)}
    own = goalie_games.reindex(columns=["id", "gameId", "xga", "gsax_goals"]).fillna(0)
    own["team"] = [team_of.get((g, i)) for g, i in zip(own.gameId, own.id)]
    own = own[[(g, t) in picked for g, t in zip(own.gameId, own.team)]]
    return (own.xga - own.gsax_goals).groupby(own.team).sum()


def team_metrics(rows, standing, saves):
    """rows: team rows of one window, columns abbrev, strength and the stats. Index: abbrev."""
    by = {s: rows[rows.strength == s].set_index("abbrev") for s in ("all", "5on5", "pp", "pk")}
    per60 = lambda s, c: by[s][c] * 3600 / by[s].toi.where(by[s].toi > 0)
    share = lambda f, a: 100 * by["5on5"][f] / (by["5on5"][f] + by["5on5"][a]).where(lambda t: t > 0)
    return pd.DataFrame({
        "ptspct": standing.ptspct,
        "gf5": per60("5on5", "goals_for"), "ga5": per60("5on5", "goals_against"), "gfpct": share("goals_for", "goals_against"),
        "xgf5": per60("5on5", "xg_for"), "xga5": per60("5on5", "xg_against"), "xgfpct": share("xg_for", "xg_against"),
        "ppg": per60("pp", "goals_for"), "pkga": per60("pk", "goals_against"),
        "finish": by["all"].goals_for - by["all"].xg_for, "goalie": saves,
    }, index=by["all"].index)


def ranks(values, lower=False):
    """1 is best. Equal values share the better rank."""
    return values.round(6).rank(ascending=lower, method="min")


def team(teams, goalie_games, infos, windows):
    """teams with pts, card values c_*, league ranks r_* and division ranks d_* on the all strengths rows."""
    division = {t: i for i, names in enumerate(DIVISIONS) for t in names.split()}
    parts = []
    for window, games in windows.items():
        rows = teams[teams.window == window]
        standing = results(infos, games)
        values = team_metrics(rows, standing, goalie_saves(goalie_games, infos, games))
        standing = standing.reindex(values.index)
        # points percentage, then the NHL's first tie breakers
        order = (standing.ptspct * 1e9 + standing.rw * 1e6 + standing["row"] * 1e3 + standing.wins)
        added = {"pts": standing.pts}
        for name in values:
            ranked = order if name == "ptspct" else values[name]
            added[f"c_{name}"] = values[name]
            added[f"r_{name}"] = ranks(ranked, name in LOWER_IS_BETTER)
            added[f"d_{name}"] = ranked.groupby(values.index.map(division)).transform(ranks, name in LOWER_IS_BETTER)
        target = teams[(teams.window == window) & (teams.strength == "all")]
        parts.append(pd.DataFrame(added).reindex(target.abbrev).set_axis(target.index))
    return teams.join(pd.concat(parts))
