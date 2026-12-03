"""Download finished regular-season play-by-play and shift charts into data/ (cached, never re-fetched).

A shift chart is saved only if every player's ice time matches the boxscore: first the API's chart, else
NHL's HTML reports. A game where neither does is tried again on the next run.

Usage: python pipeline/download.py 2024 2025 2026   (season start years)
"""
import datetime as dt
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter

PBP = pathlib.Path(__file__).resolve().parent.parent / "data" / "pbp"
SHIFTS = PBP.parent / "shifts"
API = "https://api-web.nhle.com/v1"
STATS = "https://api.nhle.com/stats/rest/en"
REPORTS = "https://www.nhl.com/scores/htmlreports"


def get(url, parse=json.load):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "xhockey"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return parse(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500 or attempt == 4:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 4:
                raise
        time.sleep(3 * 2**attempt)


def finished_games(year):
    """Ids of finished regular-season games, walking the weekly schedule."""
    day, ids = f"{year}-09-15", []
    end = min(dt.date.today(), dt.date(year + 1, 6, 30)).isoformat()
    while day and day <= end:
        week = get(f"{API}/schedule/{day}")
        ids += [g["id"] for d in week["gameWeek"] for g in d["games"]
                if g["gameType"] == 2 and g["season"] // 10000 == year and g["gameState"] in ("OFF", "FINAL")]
        day = week.get("nextStartDate")
    return sorted(set(ids))


def clock(text):
    minutes, seconds = text.split(":")
    return int(minutes) * 60 + int(seconds)


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":")))
    tmp.rename(path)
    time.sleep(0.2)


def shifts(game_id):
    """[player, team, period, start s, end s] per shift; typeCode 505 rows are goal events."""
    reply = get(f"{STATS}/shiftcharts?cayenneExp=gameId={game_id}")
    if len(reply["data"]) < reply["total"]:
        raise SystemExit(f"shift chart of {game_id} was cut short")
    return [[r["playerId"], r["teamId"], r["period"], clock(r["startTime"]), clock(r["endTime"])]
            for r in reply["data"] if r["typeCode"] == 517 and r["startTime"] and r["endTime"]
            and clock(r["endTime"]) > clock(r["startTime"])]


def parse_report(html, team, players):
    """Shift rows from one team's time-on-ice report; players maps sweater number -> player id."""
    rows, player = [], None
    for tr in re.split(r"<tr\b", html):
        if heading := re.search(r'playerHeading[^>]*>\s*(\d+) ', tr):
            player = players.get(int(heading[1]))
            continue
        # shift number, period, "elapsed / remaining" start and end; other tables have no such pair
        cells = [c.strip() for c in re.findall(r"<td[^>]*>([^<]*)</td>", tr)]
        if player and len(cells) >= 5 and cells[0].isdigit() and "/" in cells[2] and "/" in cells[3]:
            period = 4 if cells[1] == "OT" else int(cells[1])
            start, end = (clock(c.split("/")[0].strip()) for c in cells[2:4])
            rows.append([player, team, period, start, end if end >= start else 1200])
    return rows


def report_shifts(game_id):
    """The same rows from NHL's HTML reports."""
    game = json.loads((PBP / f"{game_id}.json").read_text())
    year, rows = int(game_id[:4]), []
    for prefix, side in (("TH", "homeTeam"), ("TV", "awayTeam")):
        team = game[side]["id"]
        players = {p["sweaterNumber"]: p["playerId"] for p in game["rosterSpots"] if p["teamId"] == team}
        try:
            html = get(f"{REPORTS}/{year}{year + 1}/{prefix}{game_id[4:]}.HTM",
                       lambda r: r.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            return []
        parsed = parse_report(html, team, players)
        if not parsed:
            return []
        rows += parsed
        time.sleep(0.2)
    return rows


def matches(rows, boxscore, tolerance=5):
    """True if the shifts add up to every dressed player's boxscore ice time."""
    toi = Counter()
    for player, _, _, start, end in rows:
        toi[player] += end - start
    return bool(rows) and all(
        abs(toi[p["playerId"]] - clock(p["toi"])) <= tolerance
        for side in ("homeTeam", "awayTeam")
        for group in ("forwards", "defense", "goalies")
        for p in boxscore["playerByGameStats"][side][group])


def verified_shifts(game_id):
    """{"source": "api" | "report", "rows": [...]}, or None if neither source matches the boxscore."""
    boxscore = get(f"{API}/gamecenter/{game_id}/boxscore")
    for source, fetch in (("api", shifts), ("report", report_shifts)):
        rows = fetch(game_id)
        if matches(rows, boxscore):
            return {"source": source, "rows": rows}
    return None


def birth_dates(year):
    """{player id: birth date} of everyone who played the season. The endpoint gives 100 rows a request."""
    dates = {}
    for kind in ("skater", "goalie"):
        start, total, seen = 0, 1, set()
        while start < total:
            reply = get(f"{STATS}/{kind}/bios?limit=100&start={start}&sort=playerId&cayenneExp=seasonId={year}{year + 1}%20and%20gameTypeId=2")
            dates |= {str(r["playerId"]): r["birthDate"] for r in reply["data"] if r.get("birthDate")}
            seen |= {r["playerId"] for r in reply["data"]}
            start, total = start + 100, reply["total"]
            time.sleep(0.2)
        if len(seen) < total:  # unsorted pages overlap and skip players
            raise SystemExit(f"{kind} bios of {year} were cut short")
    return dict(sorted(dates.items()))


def main(years):
    PBP.mkdir(parents=True, exist_ok=True)
    SHIFTS.mkdir(parents=True, exist_ok=True)
    for year in years:
        # A fully cached past season needs no schedule requests.
        if len(list(PBP.glob(f"{year}02*.json"))) >= 1312:
            print(year, "play-by-play complete in cache")
        else:
            missing = [g for g in finished_games(year) if not (PBP / f"{g}.json").exists()]
            for gid in missing:
                save(PBP / f"{gid}.json", get(f"{API}/gamecenter/{gid}/play-by-play"))
            print(year, "downloaded", len(missing), flush=True)
        sources, failed = Counter(), []
        for path in sorted(PBP.glob(f"{year}02*.json")):
            if (SHIFTS / path.name).exists():
                continue
            if chart := verified_shifts(path.stem):
                save(SHIFTS / path.name, chart)
                sources[chart["source"]] += 1
            else:
                failed.append(path.stem)
        # Kept beside the shift charts so the CI cache carries it. Only the latest season can gain players.
        bios = SHIFTS / f"bios-{year}.json"
        if year == max(years) or not bios.exists():
            save(bios, birth_dates(year))
        print(year, "new shift charts", dict(sources), "failed the boxscore check", len(failed), *failed, flush=True)


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]])
