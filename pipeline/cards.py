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
PERCENTILES = ["war", *war.COMPONENTS, "g60", "a160"]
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


def percentiles(wins, group):
    """Adds cmp_n, cmp_season and pct_* to wins (one season's war_rows, in place), compared with group's players.

    WAR and its parts are compared per 84 games, so that a season in progress can be held against a full one.
    A defenseman's total leaves finishing out, as HockeyStats' card does.
    """
    def rate(rows, name, defense):
        if name in ("g60", "a160"):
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
            for name in PERCENTILES:
                wins.loc[mine, f"pct_{name}"] = np.round(percentile(rate(wins[mine], name, defense), rate(compared, name, defense)))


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
