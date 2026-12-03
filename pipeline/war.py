"""Wins above replacement per player and season: six components in goals, then wins.

Skaters: even-strength offence and defence, power-play offence, penalty-kill defence (RAPM x ice time),
penalties and shooting. Goalies: goals saved above expected. See docs/decisions.md.
"""
import numpy as np
import pandas as pd

EXPONENT = 2.022  # Pythagorean expectation, as published by HockeyStats
COMPONENTS = ["ev_off", "ev_def", "pp_off", "pk_def", "pen", "shoot"]
# a skater is replacement level for a component when this far down the team in ice time per game
RANKS = {"ev": {"F": 13, "D": 7}, "pp": {"F": 9, "D": 4}, "pk": {"F": 8, "D": 6}, "all": {"F": 13, "D": 7}}
# component -> (ice time it scales with, ranking that defines replacement level)
BASIS = {"ev_off": ("toi_ev", "ev"), "ev_def": ("toi_ev", "ev"), "pp_off": ("toi_pp", "pp"),
         "pk_def": ("toi_pk", "pk"), "pen": ("toi", "all"), "shoot": ("toi", "ev")}


def goals_per_win(goals_per_game):
    """Goals (both teams, without empty nets and shootouts) that add one win.

    Pythagorean W% = GF^k / (GF^k + GA^k) has slope k / (4g) at GF = GA = g goals per team and game.
    """
    return 4 * (goals_per_game / 2) / EXPONENT


def penalty_value(team_pp):
    """(net goals of power plays, power-play minutes) from team rows at "pp"."""
    return float(team_pp.goals_for.sum() - team_pp.goals_against.sum()), float(team_pp.toi.sum() / 60)


def skater_values(skaters, ratings, minute_value):
    """Goals above average per component. skaters: season-window skater rows; ratings: the rapm rows."""
    by = {s: g.set_index("id") for s, g in skaters.groupby("strength")}
    out = by["all"][["name", "team", "headshot", "position", "gp"]].copy()
    out["pos_group"] = np.where(out.position == "D", "D", "F")

    def col(strength, name):
        return by[strength].get(name, pd.Series(0.0, index=out.index)).reindex(out.index).fillna(0)

    rated = {s: g.set_index("id").reindex(out.index).fillna({"off": 0, "def": 0, "toi": 0}) for s, g in ratings.groupby("strength")}
    out["toi"] = col("all", "toi")
    for state in ("ev", "pp", "pk"):
        out[f"toi_{state}"] = rated[state].toi
    out["ev_off"] = rated["ev"].off * rated["ev"].toi / 3600
    out["ev_def"] = -rated["ev"]["def"] * rated["ev"].toi / 3600  # fewer xG against is positive
    out["pp_off"] = rated["pp"].off * rated["pp"].toi / 3600
    out["pk_def"] = -rated["pk"]["def"] * rated["pk"].toi / 3600
    # drawn minus taken, against what the position does in the same ice time
    # ponytail: every penalty counts as two minutes; majors mostly come in offsetting pairs
    net = 2 * (col("all", "penalties_drawn") - col("all", "penalties"))
    usual = net.groupby(out.pos_group).transform("sum") / out.toi.groupby(out.pos_group).transform("sum")
    out["pen"] = (net - usual * out.toi) * minute_value
    # goals above individual xG, each strength against the league's finishing at that strength
    out["shoot"] = 0.0
    for strength in ("ev", "pp", "pk"):
        goals, xg = col(strength, "goals"), col(strength, "xg")
        if xg.sum():
            out["shoot"] += goals - xg * goals.sum() / xg.sum()
    for state in RANKS:
        per_game = col(state, "toi") / out.gp
        # ponytail: a traded player is ranked, with the whole season, on the last team
        out[f"rank_{state}"] = per_game.groupby([out.team, out.pos_group]).rank(ascending=False, method="first")
    return out


def goalie_values(goalies):
    g = goalies[goalies.strength == "all"].set_index("id")
    out = g[["name", "team", "headshot", "gp", "toi"]].copy()
    out["position"] = out["pos_group"] = "G"
    out["gsax"] = g.get("xga", 0) - g.get("gsax_goals", 0)
    # third-string and below: by games played on the team
    out["replacement"] = out.gp.groupby(out.team).rank(ascending=False, method="first") >= 3
    return out


def replacement_sums(skaters, goalies):
    """{(component, group): (goals above average, ice time)} of the replacement-level players."""
    out = {}
    for component, (toi, rank) in BASIS.items():
        for group in ("F", "D"):
            part = skaters[(skaters.pos_group == group) & (skaters[f"rank_{rank}"] >= RANKS[rank][group])]
            out[component, group] = (float(part[component].sum()), float(part[toi].sum()))
    backups = goalies[goalies.replacement]
    out["gsax", "G"] = (float(backups.gsax.sum()), float(backups.toi.sum()))
    return out


def season(skaters, goalies, teams, ratings, previous=None):
    """(war rows, one-row season coefficients, history).

    skaters, goalies, teams: season_tables' frames. previous: the history of the earlier seasons;
    replacement levels and the penalty value are pooled over up to the three latest seasons.
    """
    skaters, goalies, teams = (f[f.window == "season"] for f in (skaters, goalies, teams))
    history = list(previous or [])[-2:]
    penalty = penalty_value(teams[teams.strength == "pp"])
    pooled_penalty = np.sum([h["penalty"] for h in history] + [penalty], axis=0)
    minute_value = float(pooled_penalty[0] / pooled_penalty[1])

    s, g = skater_values(skaters, ratings, minute_value), goalie_values(goalies)
    history.append({"penalty": penalty, "replacement": replacement_sums(s, g)})
    rates = {}
    for key in history[-1]["replacement"]:
        total = np.sum([h["replacement"][key] for h in history], axis=0)
        rates[key] = float(total[0] / total[1]) if total[1] else 0.0  # goals per second

    allg = goalies[goalies.strength == "all"]
    games = int(teams[teams.strength == "all"].gp.sum() // 2)
    per_win = goals_per_win(allg.gsax_goals.sum() / games)

    war_columns = []
    for component, (toi, _) in BASIS.items():
        repl = s.pos_group.map({group: rates[component, group] for group in ("F", "D")})
        s[f"gaa_{component}"] = s[component]
        s[component] = (s[component] - repl * s[toi]) / per_win
        war_columns.append(component)
    s["war"] = s[war_columns].sum(axis=1)
    s["role_rank"] = s.rank_ev  # even strength ice time rank within team and position group
    ev = ratings[ratings.strength == "ev"].set_index("id").reindex(s.index)
    s["rapm_off"], s["rapm_def"] = ev.off, -ev["def"]  # per 60; positive is good for both
    g["gaa_gsax"] = g.gsax
    g["gsax"] = (g.gsax - rates["gsax", "G"] * g.toi) / per_win
    g["war"] = g.gsax

    keep = ["name", "team", "headshot", "position", "gp", "toi"]  # the group is D, G or else F
    rows = pd.concat([
        s[keep + ["toi_ev", "toi_pp", "toi_pk", "war", *war_columns, "rapm_off", "rapm_def", "role_rank",
           *(f"gaa_{c}" for c in COMPONENTS)]],
        g[keep + ["war", "gsax", "gaa_gsax"]]])
    rows = rows.rename_axis("id").reset_index()
    rows.insert(1, "window", "season")
    rows.insert(2, "strength", "all")

    coefficients = {"id": 0, "window": "season", "strength": "all", "gp": games, "goals_per_win": per_win,
                    "penalty_minute": minute_value}
    # per 60 minutes, goals above average of a replacement player
    coefficients |= {f"repl_{c}_{group}": rate * 3600 for (c, group), rate in rates.items()}
    return rows, pd.DataFrame([coefficients]), history


def team_war(rows):
    """Team sums by component and position group, indexed by abbreviation.

    ponytail: a traded player's whole season counts for the last team.
    """
    skater = rows[rows.position != "G"]
    out = skater.groupby("team")[COMPONENTS].sum().add_prefix("war_")
    for group, part in (("f", skater[skater.position != "D"]), ("d", skater[skater.position == "D"]),
                        ("g", rows[rows.position == "G"])):
        out[f"war_{group}"] = part.groupby("team").war.sum()
    out["war"] = rows.groupby("team").war.sum()
    return out.fillna(0)
