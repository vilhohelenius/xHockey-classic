"""Download finished regular-season play-by-play into data/pbp/ (cached, never re-fetched).

Usage: python pipeline/download.py 2024 2025 2026   (season start years)
"""
import datetime as dt
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request

PBP = pathlib.Path(__file__).resolve().parent.parent / "data" / "pbp"
API = "https://api-web.nhle.com/v1"


def get(url):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "xhockey"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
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


def main(years):
    PBP.mkdir(parents=True, exist_ok=True)
    for year in years:
        # A fully cached past season needs no schedule requests.
        if len(list(PBP.glob(f"{year}02*.json"))) >= 1312:
            print(year, "complete in cache")
            continue
        missing = [g for g in finished_games(year) if not (PBP / f"{g}.json").exists()]
        for gid in missing:
            game = get(f"{API}/gamecenter/{gid}/play-by-play")
            tmp = PBP / f"{gid}.tmp"
            tmp.write_text(json.dumps(game, separators=(",", ":")))
            tmp.rename(PBP / f"{gid}.json")
            time.sleep(0.2)
        print(year, "downloaded", len(missing))


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]])
