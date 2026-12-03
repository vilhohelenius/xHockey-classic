"""Stint checks on cached games (needs pipeline/download.py data) and a synthetic recovery test for the ridge."""
import json
import pathlib
import sys

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import aggregate as a  # noqa: E402
import rapm  # noqa: E402


def test_stints_add_up():
    paths = sorted((ROOT / "data" / "pbp").glob("202502*.json"))[:20]
    shots = a.score_shots(paths)
    for path in paths:
        d = json.loads(path.read_text())
        shifts = a.load_shifts(path)
        game = shots[shots.gameId == d["id"]]
        s = rapm.game_stints(d, game, shifts, a.plays_of(d))
        # seconds by team and strength equal ice_time(); each stint's strength is that of its skaters and goalies
        home = d["homeTeam"]["id"]
        goalies = {p["playerId"] for p in d["rosterSpots"] if p["positionCode"] == "G"}
        team_of, _ = a.rosters(d, shifts)
        ice = a.seconds_on_ice(shifts)
        mine, at = {}, {team: 0 for team in set(s.team)}
        seconds = [on for period in ice.values() for on in period]
        for r in s.itertuples():
            on = seconds[at[r.team]]
            at[r.team] += r.seconds
            code = a.situation(on, team_of, goalies, home)
            key = r.team, a.strength(code, r.team == home)
            mine[key] = mine.get(key, 0) + r.seconds
        assert mine == a.ice_time(d, shifts)[0], d["id"]
        assert abs(s.xg.sum() - game.xg.sum()) < 1e-4, d["id"]  # xg is float32


def synthetic(rng, n=60, games=200):
    off, deff = rng.normal(0, 0.4, n), rng.normal(0, 0.4, n)
    rows = []
    for game in range(games):
        for _ in range(100):
            ids = rng.choice(n, 10, replace=False)
            seconds = int(rng.integers(5, 60))
            rate = 2.5 + off[ids[:5]].sum() + deff[ids[5:]].sum()
            rows.append({"gameId": game, "team": 1, "opponent": 2, "home": 1, "state": "ev", "seconds": seconds,
                         "xg": rate * seconds / 3600 + rng.normal(0, 0.02), "off": tuple(ids[:5]), "def": tuple(ids[5:]),
                         "zone": "fly", "diff": 0, "after_pp": "", "fly_pp": 0})
    return pd.DataFrame(rows), off, deff


def test_ridge_recovers_players():
    stints, off, deff = synthetic(np.random.default_rng(1))
    X, _ = rapm.design(stints, list(range(60)), set())
    y = stints.xg.to_numpy() / stints.seconds.to_numpy() * 3600
    beta, lam = rapm.ridge(X, y, stints.seconds.to_numpy(float), stints.gameId, [1.0, 10, 100, 1000, 10000, 100000])
    for truth, found in ((off, beta[1:61]), (deff, beta[61:121])):
        r = np.corrcoef(pd.Series(truth).rank(), pd.Series(found).rank())[0, 1]
        assert r > 0.7, (r, lam)
    assert abs(np.mean(beta[1:61])) < 0.1


def test_prior_pulls_unseen_players():
    stints, *_ = synthetic(np.random.default_rng(2), games=20)
    stints = pd.concat([stints, stints.assign(state="pp")], ignore_index=True)
    # player 99 plays one stint: the estimate stays at the prior
    stints.at[0, "off"] = (99, *stints.at[0, "off"][1:])
    prior = {m: {99: (0.5, -0.5)} for m in rapm.MODELS}
    result = rapm.fit(stints, {}, set(), prior)["ev"]
    assert abs(result.off[99] - 0.5) < 0.1 and abs(result["def"][99] + 0.5) < 0.1
    for side in ("off", "def"):
        assert abs(np.average(result[side], weights=result[f"toi_{side}"])) < 1e-9


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok", name)
