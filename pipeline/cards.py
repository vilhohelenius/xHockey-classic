"""Values the player cards show beside WAR: age, comparison percentiles and the multi-season average.

Computed here so the site only reads and renders them. See docs/decisions.md.
"""
import datetime as dt

import numpy as np
import pandas as pd

import war

MIN_5V5 = 200 * 60  # seconds of 5on5 ice time to be in the comparison group
WEIGHTS = (3, 2, 1)  # this season and the two before, times games played
PERCENTILES = ["war", *war.COMPONENTS, "g60", "a160"]


def percentile(values, group):
    """Share (0-100) of the group that each value beats."""
    return np.searchsorted(np.sort(group), values, side="left") / len(group) * 100


def weighted_war(seasons):
    """WAR per 82 games over seasons given newest first as (war, games), recent ones weighted more."""
    total = sum(w * value for w, (value, _) in zip(WEIGHTS, seasons))
    games = sum(w * gp for w, (_, gp) in zip(WEIGHTS, seasons))
    return 82 * total / games if games else 0.0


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
    for group in (out.position == "D", ~out.position.isin(["D", "G"])):
        compared = out[group & (out.toi_5v5 > MIN_5V5)]
        if len(compared):
            out.loc[group, "cmp_n"] = len(compared)
            for name in PERCENTILES:
                out.loc[group, f"pct_{name}"] = np.round(percentile(out.loc[group, name], compared[name]))
    return out.reset_index()[[*wins.columns, *(c for c in out.columns if c not in wins.columns)]]
