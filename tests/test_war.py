"""WAR checks on the cached season tables of data/season (run pipeline/aggregate.py first)."""
import pathlib
import sys

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import war  # noqa: E402


def seasons():
    return [pd.read_pickle(f) for f in sorted((ROOT / "data" / "season").glob("20??-*.pkl"))]  # our own output


def test_goals_per_win():
    # a team scoring g and allowing g: one more goal-per-win's worth of goals over 82 games adds one win
    g, k, n = 3.0, war.EXPONENT, 82
    extra = war.goals_per_win(2 * g) / n
    wins = n * (g + extra) ** k / ((g + extra) ** k + g**k) - n / 2
    assert abs(wins - 1) < 0.03, wins


def test_components_and_goalies():
    assert seasons(), "run pipeline/aggregate.py first"
    for teams, goalies, skaters, _, _, rows, coefficients in seasons():
        s = rows[rows.position != "G"]
        assert np.allclose(s[war.COMPONENTS].sum(axis=1), s.war)
        assert len(s) == skaters[(skaters.window == "season") & (skaters.strength == "all")].id.nunique()
        g = goalies[(goalies.window == "season") & (goalies.strength == "all")].set_index("id")
        mine = rows[rows.position == "G"].set_index("id")
        assert np.allclose(mine.gaa_gsax, (g.xga - g.gsax_goals).reindex(mine.index))
        # values above average cancel out over the league (pp and pk ratings are centred too)
        for c in ("ev_off", "ev_def", "pp_off", "pk_def", "pen"):
            assert abs(s[f"gaa_{c}"].sum()) < 1, (c, s[f"gaa_{c}"].sum())
        assert 4.5 < coefficients.goals_per_win.iloc[0] < 6.2


def test_replacement_players_average_zero():
    for _, goalies, skaters, _, ratings, rows, _ in seasons():
        values = war.skater_values(skaters[skaters.window == "season"], ratings, 0.11)
        low = values[((values.pos_group == "F") & (values.rank_ev >= 13)) | ((values.pos_group == "D") & (values.rank_ev >= 7))]
        mean = rows.set_index("id").war.reindex(low.index).mean()
        assert abs(mean) < 0.05, mean


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok", name)
