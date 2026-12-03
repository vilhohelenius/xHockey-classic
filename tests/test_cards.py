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


def test_usage_and_three_year():
    ids = tuple(range(1, 11))
    stints = pd.DataFrame([{"state": "ev", "seconds": 60, "off": ids[:5], "def": ids[5:]},
                           {"state": "pp", "seconds": 60, "off": ids[:5], "def": ids[5:9]}])
    out = cards.usage(stints, {i: float(i) for i in ids})
    assert out.comp[1] == 8 and out.mates[1] == 3.5

    def season(year, values):
        return pd.DataFrame({"id": [1, 2, 3], "position": "C", "season": year, "gp": 10, "toi_5v5": 20000,
                             "war": values, "cmp_season": year, **{c: 0.0 for c in war.COMPONENTS},
                             **{c: 0.0 for c in cards.BY_5V5}})

    now = season(20262027, [1.0, 2.0, 3.0])
    cards.three_year([now, season(20252026, [9.0, 0.0, 0.0])])
    assert list(now.pct3_war) == [67, 0, 33]  # (3*1+2*9)/5 = 4.2, 1.2, 1.8


def test_goalie_rates_and_percentiles():
    wins = pd.DataFrame({"id": [1, 2], "position": "G", "season": 20262027, "team": "AAA", "gp": [3, 1],
                         "toi": [100000.0, 100000.0], "war": [2.0, 1.0], "toi_5v5": np.nan})
    season = pd.DataFrame([{"id": i, "strength": s, "toi": 3600.0, "xga": 3.0, "gsax_goals": i, "gsax_shots": 30}
                           for i in (1, 2) for s in ("all", "ev")])
    games = pd.DataFrame({"id": [1, 1, 1], "gameId": [1, 2, 3], "toi": [3600, 3600, 60], "xga": [3.0, 1.0, 0],
                          "gsax_goals": [1, 3, 0]})
    cards.goalie(wins, season, games)
    one = wins.iloc[0]
    assert (one.g_starts, one.g_quality, one.g_excellent, one.g_bad, one.g_steady) == (2, 50, 50, 50, -2)
    assert one.role_rank == 1 and np.isnan(wins.g_quality[1]) and np.isnan(one.g_high)
    cards.percentiles(wins, wins)
    cards.three_year([wins])
    assert list(wins.pct_war) == [50, 0] == list(wins.pct3_war) and np.isnan(wins.pct_g_quality[1])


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
