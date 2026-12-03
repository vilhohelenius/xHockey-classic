"""Run: python tests/test_cards.py"""
import pathlib
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))
import cards  # noqa: E402
import war  # noqa: E402


def test_percentiles_use_own_group_with_enough_ice_time():
    ids = range(1, 8)
    wins = pd.DataFrame({"id": ids, "position": ["C", "L", "R", "C", "D", "G", "C"], "war": [1.0, 2.0, 3.0, 9.0, 0.5, 4.0, -1.0],
                         "gp": 41, **{c: 0.0 for c in war.COMPONENTS}})
    toi = [20000, 20000, 20000, 100, 20000, 0, 20000]  # player 4 has too little to be compared against
    skaters = pd.DataFrame({"id": ids, "strength": "5on5", "toi": toi, "goals": 10, "a1": 5})
    out = cards.player(wins, skaters, [{1: (1.0, 82)}], {1: "2000-10-01"}, 2026).set_index("id")
    assert list(out.cmp_n.dropna().unique()) == [4, 1]  # forwards, defensemen
    assert list(out.pct_war.loc[[7, 1, 2, 3, 4]]) == [0, 25, 50, 75, 100]  # monotonic, 0-100
    assert np.isnan(out.pct_war[6]) and np.isnan(out.age[2]) and out.age[1] == 26
    assert out.war3[1] == 82 * (3 * 1 + 2 * 1) / (3 * 41 + 2 * 82)


if __name__ == "__main__":
    test_percentiles_use_own_group_with_enough_ice_time()
    print("ok test_percentiles_use_own_group_with_enough_ice_time")
