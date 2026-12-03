"""Run: python tests/test_cards.py"""
import pathlib
import re
import sys

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import cards  # noqa: E402
import war  # noqa: E402


def test_percentiles_use_own_group_with_enough_ice_time():
    ids = range(1, 8)
    wins = pd.DataFrame({"id": ids, "position": ["C", "L", "R", "C", "D", "G", "C"], "war": [1.0, 2.0, 3.0, 9.0, 0.5, 4.0, -1.0],
                         "gp": 41, "season": 20252026, **{c: 0.0 for c in war.COMPONENTS}})
    toi = [20000, 20000, 20000, 100, 20000, 0, 20000]  # player 4 has too little to be compared against
    skaters = pd.DataFrame({"id": ids, "strength": "5on5", "toi": toi, "goals": 10, "a1": 5})
    out = cards.player(wins, skaters, [{1: (1.0, 82)}], {1: "2000-10-01"}, 2026).set_index("id")
    out = out.reset_index()
    cards.percentiles(out, out)
    # half the games and half the value is the same rate; finishing is not part of a defenseman's total
    now = out.assign(gp=out.gp / 2, war=out.war / 2, shoot=np.where(out.id == 5, 5.0, 0.0), season=20262027)
    cards.percentiles(now, out)
    assert list(now.pct_war[:4]) == list(out.pct_war[:4]) and now.cmp_season[0] == 20252026 and now.pct_war[4] == 0
    out = out.set_index("id")
    assert list(out.cmp_n.dropna().unique()) == [4, 1]  # forwards, defensemen
    assert list(out.pct_war.loc[[7, 1, 2, 3, 4]]) == [0, 25, 50, 75, 100]  # monotonic, 0-100
    assert np.isnan(out.pct_war[6]) and np.isnan(out.age[2]) and out.age[1] == 26
    assert out.war3[1] == 84 * (3 * 1 + 2 * 1) / (3 * 41 + 2 * 82)


def test_standings_and_ranks():
    def game(i, home, away, end):
        return {"id": i, "date": f"2026-10-{i:02}", "score": {1: home, 2: away}, "end": end, "abbrev": {1: "AAA", 2: "BBB"}}

    games = [game(1, 3, 1, "REG"), game(2, 2, 3, "SO"), game(3, 4, 3, "OT")]
    out = cards.results(games)
    assert list(out.loc["AAA", ["pts", "rw", "row", "wins"]]) == [5, 1, 2, 2]
    assert list(out.loc["BBB", ["pts", "rw", "row", "wins"]]) == [3, 0, 0, 1]
    assert cards.results(games, 1).pts.to_dict() == {"AAA": 2, "BBB": 1}
    assert list(cards.ranks(pd.Series([1.0, 3.0, 3.0]))) == [3, 1, 1]
    assert list(cards.ranks(pd.Series([1.0, 3.0]), lower=True)) == [1, 2]


def test_divisions_match_the_web():
    ts = (ROOT / "web" / "functions" / "_shared" / "divisions.ts").read_text()
    web = {" ".join(re.findall(r'"([A-Z]{3})"', line)) for line in ts.splitlines() if line.count('"') >= 16}
    assert web == set(cards.DIVISIONS)


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok", name)
