"""Playoff odds -> data/odds.sql: the latest season simulation of the owner's Morning Hockey project.

Reads its D1 database (SELECT only) over Cloudflare's API with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
The forecast is indicative; xHockey does not compute it.
"""
import json
import os
import urllib.request
from pathlib import Path

from d1 import quote

SOURCE = "morning_hockey_db"
STANDINGS = "https://api-web.nhle.com/v1/standings/now"
VALUES = ["exp_points", "p_playoffs", "p_round2", "p_conf_final", "p_final", "p_cup"]
QUERY = (f"SELECT season, as_of, abbrev, {', '.join(VALUES)} FROM season_sim "
         "WHERE season = (SELECT MAX(season) FROM season_sim) "
         "AND as_of = (SELECT MAX(as_of) FROM season_sim WHERE season = (SELECT MAX(season) FROM season_sim))")
OPPONENTS = ("SELECT abbrev, round, opponent, p FROM season_sim_opponents "
             "WHERE season = (SELECT MAX(season) FROM season_sim)")


def call(path, body=None):
    url = f"https://api.cloudflare.com/client/v4/accounts/{os.environ['CLOUDFLARE_ACCOUNT_ID']}/d1/database{path}"
    request = urllib.request.Request(url, data=body and json.dumps(body).encode(), headers={
        "Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}", "Content-Type": "application/json",
        "User-Agent": "xhockey"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)["result"]


def clinched(standings, season):
    """Teams with a playoff spot by the NHL's own marker: x playoffs, y division, z conference, p league."""
    return {t["teamAbbrev"]["default"] for t in standings
            if t["seasonId"] == season and t.get("clinchIndicator") in ("x", "y", "z", "p")}


def mark(rows, spots):
    return [{**r, "p_playoffs": 1, "clinched": 1} if r["abbrev"] in spots else r for r in rows]


def opponents_script(rows, opponents):
    """One row per team: {round: [[opponent, share of all simulations], ...]}, likeliest first.

    The source deletes and reinserts its rows without a transaction, so a read may find the table empty or
    partial. A full one holds about 16 first round rows' worth (8 series, both sides); less than 12: keep the old.
    """
    if sum(o["p"] for o in opponents if o["round"] == 1) < 12:
        return ""
    lines = ["CREATE TABLE IF NOT EXISTS playoff_opponents (abbrev TEXT PRIMARY KEY, season INTEGER, data TEXT) WITHOUT ROWID;"]
    for r in rows:
        rounds = {}
        for o in sorted(opponents, key=lambda o: (o["round"], -o["p"], o["opponent"])):
            if o["abbrev"] == r["abbrev"]:
                rounds.setdefault(o["round"], []).append([o["opponent"], o["p"]])
        data = json.dumps(rounds, separators=(",", ":"))
        lines.append(f"INSERT INTO playoff_opponents VALUES ({quote(r['abbrev'])}, {quote(r['season'])}, {quote(data)}) "
                     "ON CONFLICT (abbrev) DO UPDATE SET season = excluded.season, data = excluded.data "
                     "WHERE data IS NOT excluded.data OR season IS NOT excluded.season;")
    return "\n".join(lines) + "\n"


def script(rows):
    """Upserts by team; the percentages are stored as JSON. 32 rows a day at most."""
    lines = ["CREATE TABLE IF NOT EXISTS playoff_odds (abbrev TEXT PRIMARY KEY, season INTEGER, as_of TEXT, data TEXT) WITHOUT ROWID;"]
    for r in rows:
        data = json.dumps({k: r[k] for k in [*VALUES, "clinched"] if r.get(k) is not None}, separators=(",", ":"))
        lines.append(f"INSERT INTO playoff_odds VALUES ({quote(r['abbrev'])}, {quote(r['season'])}, {quote(r['as_of'])}, {quote(data)}) "
                     "ON CONFLICT (abbrev) DO UPDATE SET season = excluded.season, as_of = excluded.as_of, data = excluded.data "
                     "WHERE data IS NOT excluded.data OR as_of IS NOT excluded.as_of;")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    database = next(d["uuid"] for d in call(f"?name={SOURCE}") if d["name"] == SOURCE)
    rows = call(f"/{database}/query", {"sql": QUERY})[0]["results"]
    if not rows:
        raise SystemExit("playoff odds: the source is empty, keeping the old forecast")
    try:
        request = urllib.request.Request(STANDINGS, headers={"User-Agent": "xhockey"})
        with urllib.request.urlopen(request, timeout=60) as response:
            rows = mark(rows, clinched(json.load(response)["standings"], rows[0]["season"]))
    except OSError as error:  # clinched teams then read >99% until the next run
        print(f"standings not read: {error}")
    try:
        opponents = call(f"/{database}/query", {"sql": OPPONENTS})[0]["results"]
    except OSError as error:  # such as the table not being there yet
        print(f"playoff opponents not read: {error}")
        opponents = []
    extra = opponents_script(rows, opponents)
    Path(__file__).parents[1].joinpath("data", "odds.sql").write_text(script(rows) + extra)
    print(f"playoff odds: {len(rows)} teams, opponents {'updated' if extra else 'kept'}")
