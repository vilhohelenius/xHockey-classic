"""Box WAR: a season's WAR estimated from box score statistics, so that it also exists for the last 10 and 20 games.

Ridge regression of WAR per 60 on per 60 counts and ice time shares, forwards and defensemen apart. No on-ice
statistics. The value is linear in a window's counts and ice time, so it equals the sum of per-game values.
Goalies have no model: their value is the WAR formula applied to the window's goals saved above expected.
"""
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold

COUNTS = ["goals", "a1", "a2", "sog", "xg", "blocks", "hits", "takeaways", "giveaways", "penalties",
          "penalties_drawn", "faceoffs_won", "faceoffs_lost"]
SHARES = ["share_ev", "share_pp", "share_pk"]  # the rest is 5on5
# defensemen hardly ever take faceoffs: on so little variation the coefficient is noise
INPUTS = {"F": [*COUNTS, *SHARES], "D": [c for c in [*COUNTS, *SHARES] if not c.startswith("faceoffs")]}
ALPHAS = [0.3, 1, 3, 10, 30, 100]
MIN_TOI = 200 * 60  # to train on


def features(skaters):
    """One row per (window, id) of skater rows: position group, toi and the model's inputs."""
    long = skaters.set_index(["window", "id", "strength"])
    every = long.xs("all", level="strength")
    toi = every.toi.where(every.toi > 0)
    out = pd.DataFrame({"toi": every.toi, "group": np.where(every.position == "D", "D", "F")}, index=every.index)
    for name in COUNTS:
        out[name] = every.get(name, 0) * 3600 / toi
    strengths = long.index.get_level_values("strength")
    for name in ("ev", "pp", "pk"):
        part = long.toi[strengths == name].droplevel("strength")
        if name == "ev":
            part = part - long.toi[strengths == "5on5"].droplevel("strength")  # "ev" includes 5on5
        out[f"share_{name}"] = part.reindex(out.index) / toi
    return out.fillna({c: 0 for c in [*COUNTS, *SHARES]})


def ridge(x, y, weight, alpha):
    """Weighted ridge on standardized inputs; returns (intercept, coefficients) on the original scale."""
    mean = np.average(x, axis=0, weights=weight)
    spread = np.sqrt(np.average((x - mean) ** 2, axis=0, weights=weight))
    spread[spread == 0] = 1
    model = Ridge(alpha=alpha).fit((x - mean) / spread, y, sample_weight=weight / weight.mean())
    coef = model.coef_ / spread
    return model.intercept_ - coef @ mean, coef


def fit(data):
    """data: features rows of whole seasons with "id" and "war". Returns {group: model with its validation}."""
    models = {}
    for group in ("F", "D"):
        part = data[(data.group == group) & (data.toi >= MIN_TOI)]
        x, weight = part[INPUTS[group]].to_numpy(float), part.toi.to_numpy(float)
        y = (part.war * 3600 / part.toi).to_numpy(float)
        folds = list(GroupKFold(5).split(x, y, part.id))  # a player is never on both sides

        def held_out(alpha):
            guess = np.empty_like(y)
            for train, test in folds:
                intercept, coef = ridge(x[train], y[train], weight[train], alpha)
                guess[test] = intercept + x[test] @ coef
            return guess

        errors = {a: np.average((y - held_out(a)) ** 2, weights=weight) for a in ALPHAS}
        alpha = min(errors, key=errors.get)
        intercept, coef = ridge(x, y, weight, alpha)
        # error and fit in season WAR, the unit that is read
        guess = held_out(alpha) * weight / 3600
        war = part.war.to_numpy(float)
        models[group] = {"intercept": float(intercept), "coef": dict(zip(INPUTS[group], coef.tolist())),
                         "alpha": alpha, "n": len(part),
                         "r2_rate": float(1 - errors[alpha] / np.average((y - np.average(y, weights=weight)) ** 2, weights=weight)),
                         "r2_war": float(1 - ((war - guess) ** 2).sum() / ((war - war.mean()) ** 2).sum()),
                         "mae_war": float(np.abs(war - guess).mean())}
    return models


def predict(data, models):
    """Box WAR of features rows: rate per 60 times ice time."""
    out = pd.Series(0.0, index=data.index)
    for group, model in models.items():
        part = data[data.group == group]
        rate = model["intercept"] + part[list(model["coef"])].to_numpy(float) @ np.array(list(model["coef"].values()))
        out[part.index] = rate * part.toi / 3600
    return out


def add(results):
    """Adds "box_war" to the all strengths skater and goalie rows of every season in results. Returns the models.

    results: season_tables' tuples, oldest first. The models are trained on the finished seasons only, so past
    values do not change from day to day (no daily rewrites in D1).
    """
    training = []
    for tables in results[:-1] or results:
        data = features(tables[2])
        data = data.xs("season", level="window")
        training.append(data.assign(id=data.index, war=tables[5].set_index("id").war.reindex(data.index)))
    models = fit(pd.concat(training, ignore_index=True).dropna(subset=["war"]))
    for tables in results:
        goalies, skaters, coefficients = tables[1], tables[2], tables[6].iloc[0]
        values = predict(features(skaters), models)
        rows = skaters.strength == "all"
        skaters.loc[rows, "box_war"] = values.reindex(pd.MultiIndex.from_frame(skaters.loc[rows, ["window", "id"]])).to_numpy()
        rows = goalies.strength == "all"
        g = goalies[rows]
        saved = g.get("xga", 0) - g.get("gsax_goals", 0)
        goalies.loc[rows, "box_war"] = (saved - coefficients.repl_gsax_G * g.toi / 3600) / coefficients.goals_per_win
    return models
