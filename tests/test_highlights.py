import pathlib
import sys

import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))

from highlights import highlights  # noqa: E402


def table(rows):
    return pd.DataFrame([{"window": w, "id": i, "strength": s, **r}
                         for i, r in rows for w in ("season", "l10") for s in ("all", "5on5", "pp", "pk")])


def test_cards():
    team = dict(gp=20, toi=36000, xg_for=50.0, xg_against=50.0, goals_against=50, high_shots_for=100,
                pts=30, sog_for=600, sog_against=600, faceoffs_won_for=500, faceoffs_won_against=500, rebound_shots_for=80)
    teams = table([(1, {**team, "abbrev": "AAA", "goals_for": 70}), (2, {**team, "abbrev": "BBB", "goals_for": 30})])
    goalie = dict(team="AAA", gp=10, xga=30.0, gsax_goals=20, rebound=5, x_rebound=8.0, unblocked=300)
    goalies = table([(7, {**goalie, "name": "Good"}), (8, {**goalie, "name": "Rare", "gp": 1, "xga": 90.0})])
    skater = dict(team="AAA", gp=10, goals=9, xg=4.0, gs=8.0, a1=2, a2=1,
                  penalties_drawn=3, hits=4, blocks=5,
                  faceoffs_won=40, faceoffs_lost=20)
    skaters = table([(11, {**skater, "name": "Sniper"}), (12, {**skater, "name": "Snake", "goals": 1})])
    out = highlights(teams, goalies, skaters, "2026-12-01")
    by = {t: g for t, g in out.groupby("title")}
    assert list(by["Hot finishing"].name) == ["AAA", "BBB"] and by["Hot finishing"].value.iloc[0] == "+20.0"
    assert by["Cold finishing"].name.iloc[0] == "BBB"
    assert list(by["Goalies above expected"].name) == ["Good"]  # under the minimum games is left out
    assert list(by["Results ahead of play"].name) == ["AAA"] and list(by["Play ahead of results"].name) == ["BBB"]
    assert list(dict.fromkeys(out.section)) == ["Teams this season", "Skaters this season", "Goalies this season", "Team leaders", "More"]
    assert by["Hot shooters"].name.iloc[0] == "Sniper" and by["Cold shooters"].value.iloc[0] == "-3.0"
    assert "Trending up" not in by  # no change between the windows
    assert by["Most points"].value.iloc[0] == "30" and len(by["Points"]) == 2 and by["Points"].value.iloc[0] == "12"
    assert by["Faceoffs"].value.iloc[0] == "66.7%" and by["Faceoffs"].player.iloc[0] == 11
    assert by["PDO"].value.iloc[0] == "103.3" and "headshot" in out
    assert by["Best Game Score"].value.iloc[0] == "0.80" and "Best Game Score, last 10" in by


if __name__ == "__main__":
    test_cards()
    print("ok test_cards")
