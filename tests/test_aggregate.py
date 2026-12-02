"""Run: python tests/test_aggregate.py   (needs data/pbp from pipeline/download.py)"""
import json
import pathlib
import sys

import numpy as np
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import aggregate as a  # noqa: E402
from download import get  # noqa: E402


def test_strength():
    assert a.strength("1551", True) == "5on5"
    assert a.strength("1451", True) == "pp" and a.strength("1451", False) == "pk"
    assert a.strength("1351", True) == "pp" and a.strength("1341", True) == "pp"  # 5on3, 4on3
    assert a.strength("1441", True) == a.strength("1331", True) == "ev"
    assert a.strength("0651", True) == "ev"  # pulled goalie at even strength
    assert a.strength("0641", False) == "pp" and a.strength("0641", True) == "pk"  # 6on4 power play


def test_windows_even_strength_includes_5on5():
    rows = a.frame([(1, "5on5", {"toi": 100}), (1, "ev", {"toi": 10}), (1, "pp", {"toi": 5})], 7)
    w = a.windows(rows, {7: "2026-01-01"})
    toi = w[w.window == "season"].set_index("strength").toi
    assert toi.to_dict() == {"all": 115, "5on5": 100, "ev": 110, "pp": 5, "pk": 0}


def test_skaters_against_boxscore():
    """Games played and individual counts of sampled games match the NHL boxscore."""
    columns = {"goals": "goals", "sog": "sog", "hits": "hits", "blocks": "blockedShots", "pim": "pim"}
    for path in sorted((ROOT / "data" / "pbp").glob("202502*.json"))[::130]:
        d = json.loads(path.read_text())
        s = a.frame(a.skater_rows(d, a.score_shots([path])), d["id"]).groupby("id").sum(numeric_only=True)
        box = get(f"https://api-web.nhle.com/v1/gamecenter/{d['id']}/boxscore")["playerByGameStats"]
        players = [p for side in box.values() for group in ("forwards", "defense") for p in side[group]]
        assert set(s.index) >= {p["playerId"] for p in players}, d["id"]
        extra = set(s.index) - {p["playerId"] for p in players}
        assert not extra, (d["id"], "dressed but not in boxscore", extra)
        for p in players:
            mine = s.loc[p["playerId"]]
            assert mine.a1 + mine.a2 == p["assists"], (d["id"], p["playerId"], "assists")
            for ours, theirs in columns.items():
                assert mine[ours] == p[theirs], (d["id"], p["playerId"], ours, mine[ours], p[theirs])


def test_golden_xg():
    gold = pd.read_csv(ROOT / "tests" / "golden_2024020001.csv")
    shots = a.score_shots([ROOT / "data" / "pbp" / "2024020001.json"])
    m = gold.merge(shots, on=["gameId", "eventId"], suffixes=("_gold", ""))
    assert len(m) == len(gold) == len(shots)
    assert np.allclose(m.xg, m.xg_skater, atol=1e-4)
    assert np.allclose(m.xg_goalie, m.xg_goalie_gold, atol=1e-4)


def test_against_boxscore():
    """Goals, shots on goal and goalie ice time of sampled games match the NHL boxscore."""
    paths = sorted((ROOT / "data" / "pbp").glob("202502*.json"))[::130]
    assert paths
    toi_errors = []
    for path in paths:
        d = json.loads(path.read_text())
        teams, goalies = a.game_rows(d, a.score_shots([path]))
        t = a.frame(teams, d["id"]).groupby("id").sum(numeric_only=True)
        g = a.frame(goalies, d["id"]).groupby("id")["toi"].sum()
        box = get(f"https://api-web.nhle.com/v1/gamecenter/{d['id']}/boxscore")
        shootout = box["gameOutcome"]["lastPeriodType"] == "SO"
        win = max(("homeTeam", "awayTeam"), key=lambda s: box[s]["score"])
        for side in ("homeTeam", "awayTeam"):
            team = box[side]
            assert t.goals_for[team["id"]] == team["score"] - (shootout and side == win), (d["id"], "goals")
            assert t.sog_for[team["id"]] == team["sog"], (d["id"], "sog", t.sog_for[team["id"]], team["sog"])
            for p in box["playerByGameStats"][side]["goalies"]:
                m, s = map(int, p["toi"].split(":"))
                if m or s:
                    toi_errors.append(abs(g.get(p["playerId"], 0) - (m * 60 + s)))
    print(f"goalie TOI error s: median {np.median(toi_errors):.0f}, max {max(toi_errors):.0f} (n={len(toi_errors)})")
    assert np.median(toi_errors) <= 10


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            test()
            print("ok", name)
