"""Run: python tests/test_d1.py"""
import json
import pathlib
import sqlite3
import sys

import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))
import d1  # noqa: E402


def frames(goals):
    row = dict(season=20262027, window="season", id=1, abbrev="AAA", name="O'Hara", team="AAA", headshot=None,
               position="C", gp=2)
    df = pd.DataFrame([{**row, "strength": "all", "goals": goals, "xg": 1.23456},
                       {**row, "strength": "5on5", "goals": 0, "xg": 0.0}])
    return {t: df[["season", "window", "id", *info, "gp", "strength", "goals", "xg"]] for t, info in d1.TABLES.items()}


def test_upsert_writes_only_changes():
    db = sqlite3.connect(":memory:")
    cards = pd.DataFrame([{"card": 0, "title": "T"}])

    def apply(goals):
        before = db.total_changes
        db.executescript(d1.script(frames(goals), cards))
        return db.total_changes - before - len(cards)

    assert apply(3) == len(d1.TABLES)  # one row per table
    assert apply(3) == 0
    assert apply(4) == len(d1.TABLES)
    name, data = db.execute("SELECT name, data FROM skater_rows").fetchone()
    assert name == "O'Hara" and json.loads(data) == {"all": {"goals": 4, "xg": 1.2346}, "5on5": {}}


if __name__ == "__main__":
    test_upsert_writes_only_changes()
    print("ok test_upsert_writes_only_changes")
