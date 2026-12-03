import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "pipeline"))
import odds

row = {"abbrev": "AAA", "season": 20262027, "as_of": "2026-12-03", **{k: 0.5 for k in odds.VALUES}, "p_cup": None}
db = sqlite3.connect(":memory:")
db.executescript(odds.script([row]))
db.executescript(odds.script([{**row, "as_of": "2026-12-04"}]))
assert db.execute("SELECT as_of, json_extract(data, '$.p_playoffs') FROM playoff_odds").fetchall() == [("2026-12-04", 0.5)]
assert "p_cup" not in db.execute("SELECT data FROM playoff_odds").fetchone()[0]
teams = [f"T{i:02}" for i in range(16)]
pairs = [{"abbrev": t, "round": 1, "opponent": teams[i ^ 1], "p": 1.0} for i, t in enumerate(teams)]
assert odds.opponents_script([row], pairs[:5]) == ""  # half written source: nothing is replaced
db.executescript(odds.opponents_script([{**row, "abbrev": "T00"}], pairs))
assert db.execute("SELECT data FROM playoff_opponents").fetchone()[0] == '{"1":[["T01",1.0]]}'
standings = [{"teamAbbrev": {"default": a}, "seasonId": s, "clinchIndicator": c}
             for a, s, c in [("AAA", 20262027, "x"), ("BBB", 20262027, "e"), ("CCC", 20252026, "p")]]
assert odds.clinched(standings, 20262027) == {"AAA"}
db.executescript(odds.script(odds.mark([row], {"AAA"})))
assert db.execute("SELECT json_extract(data, '$.p_playoffs'), json_extract(data, '$.clinched') FROM playoff_odds").fetchone() == (1, 1)
print("ok test_odds")
