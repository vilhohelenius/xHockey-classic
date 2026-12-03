"""Run: python tests/test_boxwar.py"""
import pathlib
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))
import boxwar  # noqa: E402


def test_recovers_a_known_formula_and_adds_up_over_games():
    rng = np.random.default_rng(0)
    data = pd.DataFrame({c: rng.uniform(0, 2, 600) for c in boxwar.COUNTS} | {c: rng.uniform(0, 0.2, 600) for c in boxwar.SHARES})
    data["toi"], data["group"], data["id"] = rng.uniform(15000, 90000, 600), np.where(rng.random(600) < 0.35, "D", "F"), np.arange(600)
    data["war"] = (0.05 * data.goals - 0.02 * data.giveaways + 0.1 * data.share_pp) * data.toi / 3600
    models = boxwar.fit(data)
    assert min(m["r2_war"] for m in models.values()) > 0.99
    assert abs(models["F"]["coef"]["goals"] - 0.05) < 0.005

    # two games summed give the sum of the two games' values
    def game(toi, goals, pp):
        row = dict.fromkeys([*boxwar.COUNTS, *boxwar.SHARES], 0.0) | {"toi": toi, "goals": goals * 3600 / toi, "share_pp": pp / toi, "group": "F"}
        return boxwar.predict(pd.DataFrame([row]), models)[0]

    assert np.isclose(game(900, 1, 100) + game(1100, 0, 50), game(2000, 1, 150))


if __name__ == "__main__":
    test_recovers_a_known_formula_and_adds_up_over_games()
    print("ok test_recovers_a_known_formula_and_adds_up_over_games")
