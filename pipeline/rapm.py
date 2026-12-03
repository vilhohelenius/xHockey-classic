"""Stints and RAPM: each skater's effect on expected goals per 60, by ridge regression over stints.

A stint is a stretch with the same skaters, goalies, score and period; it gives one row per attacking team.
Three states of the attacking team: "ev" (equal skaters, 5-5, 4-4 or 3-3), "pp" and "sh" (not modelled),
all with both goalies in net; "other" is the rest. This is stricter than aggregate.strength().
"""
import datetime as dt

import numpy as np
import pandas as pd
from scipy import sparse

from features import _sec
from onice import seconds_on_ice

FOLDS = 5
# seconds of ice time that pull a coefficient halfway to zero, roughly
LAMBDAS = [float(round(x)) for x in np.logspace(2.5, 6, 15)]
MODELS = ("ev", "pp")  # the "pp" model gives power-play offence and penalty-kill defence
# published forward prior for 5v5-type play: (intercept, slope) for xGF/60 and xGA/60
FORWARD_PRIOR = {"off": (0.008151, 0.446297), "def": (-0.003181, 0.280373)}


def state(own, opp, goalies):
    if not goalies or not 3 <= min(own, opp) <= max(own, opp) <= 5:
        return "other"
    return "ev" if own == opp else "pp" if own > opp else "sh"


def game_stints(d, shots, shifts, plays):
    """Two rows per stint. shots: this game's scored shots; plays: aggregate.plays_of(d)."""
    if not shifts:
        return pd.DataFrame()
    home, away = d["homeTeam"]["id"], d["awayTeam"]["id"]
    team_of = {player: team for player, team, *_ in shifts}
    team_of |= {p["playerId"]: p["teamId"] for p in d["rosterSpots"]}
    goalies = {p["playerId"] for p in d["rosterSpots"] if p["positionCode"] == "G"}
    xg_of = dict(zip(shots.eventId, shots.xg))
    faceoffs, goals, attempts = {}, {}, []
    for p in plays:
        det, period, t = p.get("details", {}), p["periodDescriptor"]["number"], _sec(p["timeInPeriod"])
        owner = det.get("eventOwnerTeamId")
        if p["typeDescKey"] == "faceoff" and owner:
            faceoffs[period, t] = (owner, det.get("zoneCode"))
        if p["typeDescKey"] == "goal":
            goals.setdefault((period, t), []).append(owner)
        if p["eventId"] in xg_of:
            attempts.append((period, t, owner, xg_of[p["eventId"]]))

    stints, score = [], {home: 0, away: 0}
    index = {}  # (period, second) -> stint
    for period, seconds in sorted(seconds_on_ice(shifts).items()):
        key, before = None, None  # before: state of the previous second, seen by the home team
        after_pp = {}
        for s, on in enumerate(seconds):
            for team in goals.get((period, s), []):  # a goal at s counts from second s on
                score[team] += 1
            skaters = {team: tuple(sorted(i for i in on if team_of[i] == team and i not in goalies)) for team in (home, away)}
            nets = sum(any(i in goalies and team_of[i] == team for i in on) for team in (home, away)) == 2
            now = state(len(skaters[home]), len(skaters[away]), nets)
            faceoff = faceoffs.get((period, s))
            if faceoff:
                after_pp = {}
            elif now == "ev" and before in ("pp", "sh"):  # a penalty ran out during play
                after_pp = {home: before, away: {"pp": "sh", "sh": "pp"}[before]}
            fly_pp = now in ("pp", "sh") and before == "ev" and not faceoff
            new = (skaters[home], skaters[away], nets, score[home], score[away])
            if new != key or faceoff:
                key = new
                stints.append({"seconds": 0, "skaters": skaters, "nets": nets, "faceoff": faceoff,
                               "diff": score[home] - score[away], "after_pp": dict(after_pp), "fly_pp": fly_pp,
                               "xg": {home: 0.0, away: 0.0}})
            stints[-1]["seconds"] += 1
            index[period, s] = stints[-1]
            before = now
    for period, t, owner, xg in attempts:  # an event at t belongs to the players of second t - 1
        stint = index.get((period, max(t - 1, 0)))
        if stint is not None:
            stint["xg"][owner] += xg

    rows = []
    for x in stints:
        for team, other in ((home, away), (away, home)):
            own, opp = x["skaters"][team], x["skaters"][other]
            zone = "fly"
            if x["faceoff"]:
                winner, code = x["faceoff"]
                zone = code if winner == team else {"O": "D", "D": "O"}.get(code, code)
            rows.append({"gameId": d["id"], "team": team, "opponent": other, "home": int(team == home),
                         "state": state(len(own), len(opp), x["nets"]), "seconds": x["seconds"], "xg": x["xg"][team],
                         "off": own, "def": opp, "zone": zone, "diff": x["diff"] * (1 if team == home else -1),
                         "after_pp": x["after_pp"].get(team, ""), "fly_pp": int(x["fly_pp"])})
    return pd.DataFrame(rows)


def back_to_backs(games):
    """{(game id, team)} where the team also played the day before. games: [(id, date, teams)]."""
    last, out = {}, set()
    for gid, date, teams in sorted(games, key=lambda g: (g[1], g[0])):
        day = dt.date.fromisoformat(date)
        for team in teams:
            if (day - last.get(team, dt.date.min)).days == 1:
                out.add((gid, team))
            last[team] = day
    return out


def design(rows, players, tired):
    """(X, names): intercept, one offence and one defence column per player, then the context."""
    n, at = len(players), {p: i for i, p in enumerate(players)}
    context = {"zone_O": rows.zone == "O", "zone_N": rows.zone == "N", "zone_D": rows.zone == "D",
               "home": rows.home == 1, "after_pp": rows.after_pp == "pp", "after_pk": rows.after_pp == "sh",
               "fly_pp": rows.fly_pp == 1,
               "tired": pd.Series([(g, t) in tired for g, t in zip(rows.gameId, rows.team)], index=rows.index),
               "tired_opp": pd.Series([(g, t) in tired for g, t in zip(rows.gameId, rows.opponent)], index=rows.index)}
    diff = rows["diff"].clip(-3, 3)
    context |= {f"diff_{k}": diff == k for k in (-3, -2, -1, 1, 2, 3)}
    own, opp = rows.off.map(len), rows["def"].map(len)
    context |= {f"{a}v{b}": (own == a) & (opp == b) for a, b in ((4, 4), (3, 3), (5, 3), (4, 3))}

    r, c = [], []
    for i, (off, deff) in enumerate(zip(rows.off, rows["def"])):
        r += [i] * (len(off) + len(deff) + 1)
        c += [0] + [1 + at[p] for p in off] + [1 + n + at[p] for p in deff]
    players_part = sparse.csr_matrix((np.ones(len(r)), (r, c)), shape=(len(rows), 1 + 2 * n))
    ctx = sparse.csr_matrix(np.column_stack([v.to_numpy() for v in context.values()]).astype(float))
    return sparse.hstack([players_part, ctx], format="csr"), list(context)


def ridge(X, y, w, groups, lambdas=LAMBDAS):
    """Weighted ridge with an unpenalised first column; lambda by cross-validation over whole games.

    The normal equations are built once per fold, so every further lambda costs one small solve.
    Returns (coefficients, lambda).
    """
    fold = pd.factorize(groups, sort=True)[0] % FOLDS
    parts = []
    for k in range(FOLDS):
        x, yk, wk = X[fold == k], y[fold == k], w[fold == k]
        xw = x.T.multiply(wk).tocsr()
        parts.append(((xw @ x).toarray(), xw @ yk, float(wk @ yk**2)))
    A, b = sum(p[0] for p in parts), sum(p[1] for p in parts)
    penalty = np.eye(len(b))
    penalty[0, 0] = 0

    def error(lam):
        total = 0.0
        for a, c, yy in parts:
            beta = np.linalg.solve(A - a + lam * penalty, b - c)
            total += yy - 2 * beta @ c + beta @ a @ beta  # weighted squared error on the held-out games
        return total

    best = min(lambdas, key=error)
    return np.linalg.solve(A + best * penalty, b), best


def prior_lines(before, after, minutes=200):
    """{(model, side, group): (intercept, slope)}: how vanilla values carried over from one season to the next."""
    out = {}
    for model in MODELS:
        for side in ("off", "def"):
            for group in ("F", "D"):
                if model == "ev" and group == "F":
                    out[model, side, group] = FORWARD_PRIOR[side]
                    continue
                toi = f"toi_{'off' if side == 'off' else 'def'}"
                m = before[model].join(after[model], lsuffix="_a", rsuffix="_b", how="inner")
                m = m[(m.group_a == group) & (m[f"{toi}_a"] >= minutes * 60 / (1 if model == "ev" else 4))
                      & (m[f"{toi}_b"] > 0)]
                if len(m) < 30:  # ponytail: too few to fit a line; reuse the forwards' published one
                    out[model, side, group] = FORWARD_PRIOR[side]
                    continue
                weight = np.sqrt(np.minimum(m[f"{toi}_a"], m[f"{toi}_b"]))
                slope, intercept = np.polyfit(m[f"{side}_a"], m[f"{side}_b"], 1, w=weight)
                out[model, side, group] = (float(intercept), float(slope))
    return out


def fit(stints, groups, tired, prior=None):
    """{model: frame indexed by player: off, def, toi_off, toi_def, group; attrs lambda}.

    groups: {player: "F" or "D"}. prior: {model: {player: (off, def)}} subtracted from the target before the
    fit and added back, so the ridge pulls towards the prior instead of zero.
    """
    out = {}
    for model in MODELS:
        rows = stints[stints.state == model].reset_index(drop=True)
        players = sorted({p for col in ("off", "def") for ids in rows[col] for p in ids})
        n = len(players)
        X, _ = design(rows, players, tired)
        seconds = rows.seconds.to_numpy(float)
        y = rows.xg.to_numpy() / seconds * 3600
        mean = np.zeros(X.shape[1])
        if prior:
            values = np.array([prior[model].get(p, (0.0, 0.0)) for p in players])
            mean[1:1 + n], mean[1 + n:1 + 2 * n] = values[:, 0], values[:, 1]
        beta, lam = ridge(X, y - X @ mean, seconds, rows.gameId)
        beta = beta + mean
        toi = X.T @ seconds
        frame = pd.DataFrame({"off": beta[1:1 + n], "def": beta[1 + n:1 + 2 * n], "toi_off": toi[1:1 + n],
                              "toi_def": toi[1 + n:1 + 2 * n], "group": [groups.get(p, "F") for p in players]},
                             index=pd.Index(players, name="id"))
        # values are relative to the average player on the ice: TOI-weighted mean zero
        for side in ("off", "def"):
            frame[side] -= np.average(frame[side], weights=frame[f"toi_{side}"])
        frame.attrs["lambda"] = lam
        out[model] = frame
    return out


def next_prior(final, lines):
    """The prior for the following season from this season's results."""
    return {model: {p: tuple(lines[model, side, r.group][0] + lines[model, side, r.group][1] * v
                             if v == v else 0.0  # no time on that side last season
                             for side, v in (("off", r.off), ("def", r["def"])))
                    for p, r in final[model].iterrows()}
            for model in MODELS}


def from_table(rows, suffix=""):
    """table() rows of a season back to {model: frame}; suffix "_vanilla" reads the values without a prior."""
    groups = rows.drop_duplicates("id").set_index("id").position.map(lambda p: "D" if p == "D" else "F")
    out = {}
    for model, names in (("ev", ("ev", "ev")), ("pp", ("pp", "pk"))):
        sides = {side: rows[rows.strength == name].set_index("id") for side, name in zip(("off", "def"), names)}
        frame = pd.DataFrame({s: part[s + suffix] for s, part in sides.items()})
        for side, part in sides.items():
            frame[f"toi_{side}"] = part.toi
        frame = frame.fillna({"toi_off": 0, "toi_def": 0})
        out[model] = frame.assign(group=groups.reindex(frame.index))
    return out


def table(final, vanilla):
    """Long rows for rapm_rows: one per player and state ("ev", "pp" offence, "pk" defence)."""
    out = []
    for model, sides in (("ev", (("ev", ("off", "def")),)), ("pp", (("pp", ("off",)), ("pk", ("def",))))):
        for name, kept in sides:
            part = final[model]
            part = part[part[[f"toi_{s}" for s in kept]].sum(axis=1) > 0]
            rows = pd.DataFrame({"id": part.index, "strength": name,
                                 "toi": part["toi_off" if "off" in kept else "toi_def"].to_numpy()})
            for side in kept:
                rows[side] = part[side].to_numpy()
                rows[f"{side}_vanilla"] = vanilla[model].loc[part.index, side].to_numpy()
            out.append(rows)
    return pd.concat(out, ignore_index=True)
