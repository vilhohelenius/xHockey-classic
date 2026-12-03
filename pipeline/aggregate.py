"""Play-by-play -> team, goalie and skater aggregate tables, written as data/d1.sql.

One row per (season, window, strength, team or player). Only sums are stored;
percentages, per game and per 60 are derived when displayed.

Usage: python pipeline/aggregate.py 2024 2025 2026
"""
import hashlib
import json
import pathlib
import sys
import time
from collections import defaultdict

import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "xg"))  # the vendored modules do "import features"

import adjust  # noqa: E402
import d1  # noqa: E402
import features  # noqa: E402
import outcomes  # noqa: E402
import boxwar  # noqa: E402
import cards  # noqa: E402
import rapm  # noqa: E402
import war  # noqa: E402
from highlights import highlights  # noqa: E402
from onice import seconds_on_ice, situation  # noqa: E402

# ev includes 5on5; all = ev + pp + pk
STRENGTHS = ["all", "5on5", "ev", "pp", "pk"]
WINDOWS = {"season": None, "l10": 10, "l20": 20}
DANGER = {"low": (0, 0.08), "med": (0.08, 0.20), "high": (0.20, 2)}
ADJ = json.loads((ROOT / "xg" / "adjustments.json").read_text())


def strength(code, home):
    """situationCode (away goalie, away skaters, home skaters, home goalie) seen by one team.

    Returns 5on5, ev (any other even strength: 4on4, 3on3, ...), pp or pk. As in NHL statistics, the
    extra attacker of a pulled goalie does not count: 6on5 is even strength and 6on4 a power play.
    """
    ag, ask, hsk, hg = (int(c) for c in str(code or "1551").zfill(4))
    if (ag, ask, hsk, hg) == (1, 5, 5, 1):
        return "5on5"
    away, home_sk = ask - (not ag), hsk - (not hg)
    own, opp = (home_sk, away) if home else (away, home_sk)
    return "pp" if own > opp else "pk" if own < opp else "ev"


def plays_of(d):
    return [p for p in sorted(d["plays"], key=lambda p: p["sortOrder"])
            if p["periodDescriptor"]["periodType"] != "SO" and p["periodDescriptor"]["number"] <= 4]


def estimated_ice_time(d):
    """Seconds by (team, strength) and (goalie, strength).

    ponytail: time between two events counts for the later event's situationCode, and for the goalie
    last (or first, at period start) seen facing a shot. Off by seconds; used only without a shift chart.
    """
    home, away = d["homeTeam"]["id"], d["awayTeam"]["id"]
    teams, goalies = {}, {}
    plays = plays_of(d)
    net = {}  # team -> goalie currently in its net

    def defender(p):
        det = p.get("details", {})
        if p["typeDescKey"] in features.SHOT_EVENTS and det.get("goalieInNetId"):
            return (away if det["eventOwnerTeamId"] == home else home), det["goalieInNetId"]

    for p in plays:  # starters
        if hit := defender(p):
            net.setdefault(*hit)
    prev, period = 0, None
    for i, p in enumerate(plays):
        number = p["periodDescriptor"]["number"]
        if number != period:
            prev, period = 0, number
            seen = {}
            for q in plays[i:]:
                if q["periodDescriptor"]["number"] != number:
                    break
                if hit := defender(q):
                    seen.setdefault(*hit)
            net.update(seen)
        if hit := defender(p):
            net[hit[0]] = hit[1]
        now = features._sec(p["timeInPeriod"])
        dt, prev = now - prev, now
        if dt <= 0:
            continue
        code = str(p.get("situationCode") or "1551").zfill(4)
        for team, is_home in ((home, True), (away, False)):
            s = strength(code, is_home)
            teams[team, s] = teams.get((team, s), 0) + dt
            if int(code[3 if is_home else 0]) and team in net:
                goalies[net[team], s] = goalies.get((net[team], s), 0) + dt
    return teams, goalies


def ice_time(d, shifts):
    """Seconds by (team, strength) and (goalie, strength), exact when the game has a shift chart."""
    if not shifts:
        return estimated_ice_time(d)
    home, away = d["homeTeam"]["id"], d["awayTeam"]["id"]
    team_of, goalies = rosters(d, shifts)
    teams, nets = {}, {}
    for seconds in seconds_on_ice(shifts).values():
        for on in seconds:
            code = situation(on, team_of, goalies, home)
            for team, is_home in ((home, True), (away, False)):
                s = strength(code, is_home)
                teams[team, s] = teams.get((team, s), 0) + 1
                for player in on:
                    if player in goalies and team_of[player] == team:
                        nets[player, s] = nets.get((player, s), 0) + 1
    return teams, nets


def rosters(d, shifts):
    """({player: team}, goalie ids)."""
    team_of = {player: team for player, team, *_ in shifts}
    team_of |= {p["playerId"]: p["teamId"] for p in d["rosterSpots"]}
    return team_of, {p["playerId"] for p in d["rosterSpots"] if p["positionCode"] == "G"}


LINE_MIN_TOI = 50 * 60  # seconds at 5on5 in a season
LINE_GAME_TOI = 15  # a unit played in a game; less is mostly overlap during line changes
UNITS = {"F": ("CLR", 3), "D": ("D", 2)}  # forward lines and defense pairs


def onice_rows(d, shots, shifts, units=None):
    """On-ice, off-ice, zone start and ice time stats of skaters as (player, strength, {stat: value})."""
    if not shifts:
        return []
    home, away = d["homeTeam"]["id"], d["awayTeam"]["id"]
    other = {home: away, away: home}
    team_of, goalies = rosters(d, shifts)
    skaters = {player for player, *_ in shifts} - goalies
    scored = {r.eventId: r for r in shots.itertuples()}
    ice = seconds_on_ice(shifts)
    starts = defaultdict(set)  # (period, second) -> players whose shift begins
    for player, _, period, start, _ in shifts:
        starts[period, start].add(player)

    position = {p["playerId"]: p["positionCode"] for p in d["rosterSpots"]}

    def units_on(on_ice, team):
        for kind, (codes, size) in UNITS.items():
            ids = tuple(sorted(i for i in on_ice if team_of[i] == team and position.get(i, "-") in codes))
            if len(ids) == size:
                yield team, kind, ids

    def add_unit(key, name, value):
        stats = units.setdefault(key, defaultdict(float))
        stats[name] += value
        if name == "toi":
            stats[f"game {d['id']}"] += value

    toi, on, total = defaultdict(int), defaultdict(float), defaultdict(float)
    zones = []
    for seconds in ice.values():
        for second in seconds:
            code = situation(second, team_of, goalies, home)
            by_team = {home: strength(code, True), away: strength(code, False)}
            for player in second & skaters:
                toi[player, by_team[team_of[player]]] += 1
            if units is not None and by_team[home] == "5on5":
                for team in (home, away):
                    for key in units_on(second & skaters, team):
                        add_unit(key, "toi", 1)

    for p in plays_of(d):
        typ, det, code = p["typeDescKey"], p.get("details", {}), p.get("situationCode")
        owner = det.get("eventOwnerTeamId")
        period, t = p["periodDescriptor"]["number"], features._sec(p["timeInPeriod"])
        seconds = ice.get(period, [])
        if owner not in other:
            continue
        if typ == "faceoff" and t < len(seconds):
            for player in starts.get((period, t), set()) & skaters:
                zone = det.get("zoneCode")  # seen by the winner
                if team_of[player] != owner:
                    zone = {"O": "D", "D": "O"}.get(zone, zone)
                if zone in ("O", "N", "D"):
                    zones.append((player, strength(code, team_of[player] == home), {f"zs_{zone.lower()}": 1}))
        if typ not in features.SHOT_EVENTS and typ != "blocked-shot":
            continue
        stats = {"attempts": 1}
        if typ != "blocked-shot":
            stats |= {"unblocked": 1, "goals": int(typ == "goal")}
            if (r := scored.get(p["eventId"])) is not None:
                stats["xg"] = r.xg
        now = seconds[max(t - 1, 0)] if max(t - 1, 0) < len(seconds) else set()
        for team in (owner, other[owner]):
            side, s = "for" if team == owner else "against", strength(code, team == home)
            if units is not None and s == "5on5":
                for key in units_on(now & skaters, team):
                    for name, value in stats.items():
                        add_unit(key, f"{name}_{side}", value)
            for name, value in stats.items():
                total[team, s, f"{name}_{side}"] += value
                for player in now & skaters:
                    if team_of[player] == team:
                        on[player, s, f"{name}_{side}"] += value

    rows = [(player, s, {"toi": v}) for (player, s), v in toi.items()]
    rows += [(player, s, {f"on_{name}": v}) for (player, s, name), v in on.items()]
    # off-ice: the team's total in this game minus what happened with the player on the ice
    rows += [(player, s, {f"off_{name}": value - on.get((player, s, name), 0)})
             for player in skaters for (team, s, name), value in total.items() if team == team_of[player]]
    return rows + zones


def score_shots(paths):
    """features.build rows with all model outputs and actual outcomes attached."""
    shots = features.build(paths)
    pred = outcomes.predict(shots)
    from xgboost import XGBClassifier

    goalie = XGBClassifier(enable_categorical=True)
    goalie.load_model(ROOT / "xg" / "model_goalie.json")
    cats = json.loads((ROOT / "xg" / "model_meta.json").read_text())["categories"]
    pred["xg_goalie"] = goalie.predict_proba(outcomes.matrix(shots, cats))[:, 1]
    pred["xg_flurry"] = adjust.flurry_xg(shots, pred.xg)
    return shots.join(pred.drop(columns=["gameId", "eventId"]))


def game_rows(d, shots, shifts=()):
    """Long-format stats of one game: (team rows, goalie rows) as lists of (key, strength, {stat: value})."""
    home, away = d["homeTeam"]["id"], d["awayTeam"]["id"]
    other = {home: away, away: home}
    scored = {r.eventId: r for r in shots.itertuples()}
    labels = {e: o for _, e, o, _ in outcomes.game_labels(d, shots)}
    teams, goalies = [], []

    def add(rows, key, code, is_home, stats):
        rows.append((key, strength(code, is_home), stats))

    def both(owner, code, stats):
        """stats are written as <name>_for for the acting team and <name>_against for the other."""
        for team, side in ((owner, "for"), (other[owner], "against")):
            add(teams, team, code, team == home, {f"{k}_{side}": v for k, v in stats.items()})

    score = {home: 0, away: 0}
    for p in plays_of(d):
        typ, det, code = p["typeDescKey"], p.get("details", {}), p.get("situationCode")
        owner = det.get("eventOwnerTeamId")
        if owner not in other:
            continue
        if (typ in features.SHOT_EVENTS or typ == "blocked-shot") and strength(code, owner == home) == "5on5":
            diff = score[owner] - score[other[owner]]  # shooter's view, before this event
            weighted = {"sv_corsi": adjust.weight(ADJ, "corsi", owner == home, diff)}
            if typ != "blocked-shot":
                weighted["sv_fenwick"] = adjust.weight(ADJ, "fenwick", owner == home, diff)
                if (r := scored.get(p["eventId"])) is not None:
                    weighted["sv_xg"] = r.xg * adjust.weight(ADJ, "xg", owner == home, diff)
            both(owner, code, weighted)
        if typ == "goal":
            score[owner] += 1
        if typ == "blocked-shot":  # owner = shooting team
            # teammate blocks are attempts, but NHL does not count them as blocked shots
            both(owner, code, {"attempts": 1, "blocked": int(det.get("reason") == "blocked")})
        elif typ == "faceoff":
            both(owner, code, {"faceoffs_won": 1})
        elif typ in ("hit", "takeaway"):
            both(owner, code, {f"{typ}s": 1})
        elif typ == "giveaway":
            both(owner, code, {"giveaways": 1, "dzone_giveaways": int(det.get("zoneCode") == "D")})
        elif typ == "penalty":
            both(owner, code, {"penalties": 1, "pim": det.get("duration", 0)})
        if typ not in features.SHOT_EVENTS:
            continue

        goal, on_goal = int(typ == "goal"), int(typ != "missed-shot")
        stats = {"attempts": 1, "unblocked": 1, "sog": on_goal, "missed": 1 - on_goal, "goals": goal}
        is_home = owner == home
        r = scored.get(p["eventId"])  # missing when the event has no coordinates
        if r is not None:
            stats |= {"xg": r.xg, "xg_flurry": r.xg_flurry, "x_on_goal": r.x_on_goal,
                      "x_rebound_xg": r.x_reb_xg, "created_xg": r.created_xg,
                      "rebound_shots": r.rebound}
            for name, (lo, hi) in DANGER.items():
                if lo <= r.xg < hi:
                    stats |= {f"{name}_shots": 1, f"{name}_goals": goal, f"{name}_xg": r.xg}
            for c in outcomes.CLASSES:
                stats[f"x_{c}"] = getattr(r, f"x_{c}")
            if p["eventId"] in labels:
                stats[labels[p["eventId"]]] = 1
        both(owner, code, stats)

        gid = det.get("goalieInNetId")
        if gid and r is not None:  # empty-net attempts have no goalie
            g = {"unblocked": 1, "sog": on_goal, "goals": goal, "x_rebound": r.x_rebound, "x_froze": r.x_froze}
            if p["eventId"] in labels:
                g[labels[p["eventId"]]] = 1
            if on_goal and not r.emptyNet:
                g |= {"gsax_shots": 1, "gsax_goals": goal, "xga": r.xg_goalie}
                for name, (lo, hi) in DANGER.items():
                    if lo <= r.xg_goalie < hi:
                        g |= {f"{name}_shots": 1, f"{name}_goals": goal, f"{name}_xg": r.xg_goalie}
            add(goalies, gid, code, not is_home, g)

    team_toi, goalie_toi = ice_time(d, shifts)
    teams += [(t, s, {"toi": v}) for (t, s), v in team_toi.items()]
    goalies += [(g, s, {"toi": v}) for (g, s), v in goalie_toi.items()]
    return teams, goalies


def skater_rows(d, shots):
    """Individual stats of one game as (player id, strength, {stat: value}). Every dressed skater gets a row."""
    home = d["homeTeam"]["id"]
    team_of = {p["playerId"]: p["teamId"] for p in d["rosterSpots"] if p["positionCode"] != "G"}
    scored = {r.eventId: r for r in shots.itertuples()}
    rows = [(i, "5on5", {}) for i in team_of]  # games played, also without any event

    def add(player, code, **stats):
        if player in team_of:  # skips goalies and bench penalties
            rows.append((player, strength(code, team_of[player] == home), stats))

    for p in plays_of(d):
        typ, det, code = p["typeDescKey"], p.get("details", {}), p.get("situationCode")
        if typ == "blocked-shot":
            add(det.get("shootingPlayerId"), code, attempts=1, blocked=1)
            if det.get("reason") == "blocked":  # not a teammate in the way
                add(det.get("blockingPlayerId"), code, blocks=1)
        elif typ == "faceoff":
            add(det.get("winningPlayerId"), code, faceoffs_won=1)
            add(det.get("losingPlayerId"), code, faceoffs_lost=1)
        elif typ == "hit":
            add(det.get("hittingPlayerId"), code, hits=1)
        elif typ in ("takeaway", "giveaway"):
            add(det.get("playerId"), code, **{f"{typ}s": 1})
        elif typ == "penalty":
            add(det.get("committedByPlayerId"), code, penalties=1, pim=det.get("duration", 0))
            add(det.get("drawnByPlayerId"), code, penalties_drawn=1)
        if typ not in features.SHOT_EVENTS:
            continue
        goal = int(typ == "goal")
        stats = {"attempts": 1, "unblocked": 1, "sog": int(typ != "missed-shot"), "missed": int(typ == "missed-shot"),
                 "goals": goal}
        if (r := scored.get(p["eventId"])) is not None:
            stats |= {"xg": r.xg, "rebound_shots": r.rebound, "created_xg": r.created_xg}
            for name, (lo, hi) in DANGER.items():
                if lo <= r.xg < hi:
                    stats |= {f"{name}_shots": 1, f"{name}_goals": goal, f"{name}_xg": r.xg}
        add(det.get("shootingPlayerId") or det.get("scoringPlayerId"), code, **stats)
        if goal:
            add(det.get("assist1PlayerId"), code, a1=1)
            add(det.get("assist2PlayerId"), code, a2=1)
    return rows


def skater_game_score(df):
    """Adds "gs" to a skater's rows of one game. The on-ice terms count at 5on5 only."""
    names = {"goals": "goals", "a1": "a1", "a2": "a2", "sog": "sog", "blocks": "blocks",
             "pen_drawn": "penalties_drawn", "pen_taken": "penalties", "fo_won": "faceoffs_won", "fo_lost": "faceoffs_lost"}
    onice = {"cf5": "on_attempts_for", "ca5": "on_attempts_against", "gf5": "on_goals_for", "ga5": "on_goals_against"}
    values = df.reindex(columns=[*names.values(), *onice.values()]).fillna(0)
    five = df.strength == "5on5"
    terms = {k: values[v] for k, v in names.items()} | {k: values[v].where(five, 0) for k, v in onice.items()}
    return df.assign(gs=adjust.game_score(pd.DataFrame(terms), adjust.SKATER_GS))


def goalie_game_score(df):
    values = df.reindex(columns=["goals", "sog"]).fillna(0)
    terms = pd.DataFrame({"goals_against": values.goals, "saves": values.sog - values.goals})
    return df.assign(gs=adjust.game_score(terms, adjust.GOALIE_GS))


def line_table(units, names, abbrev, full=None):
    """Season totals of the lines and pairs with enough 5on5 ice time, one row each."""
    rows = []
    for (team, kind, ids), stats in units.items():
        if stats["toi"] < LINE_MIN_TOI:
            continue
        ordered = sorted(ids, key=lambda i: (names[i], i))
        key = hashlib.sha1(f"{team} {ids}".encode()).hexdigest()[:12]  # a stable id for the upsert
        rows.append({"id": int(key, 16), "window": "season", "strength": "5on5", "team": abbrev[team], "position": kind,
                     "name": " – ".join(names[i] for i in ordered),
                     # "id:First Last" in the order of the name, for links and narrow screens
                     "players": "|".join(f"{i}:{(full or names)[i]}" for i in ordered),
                     "gp": sum(k.startswith("game ") and v >= LINE_GAME_TOI for k, v in stats.items()),
                     **{k: v for k, v in stats.items() if not k.startswith("game ")}})
    return pd.DataFrame(rows)


def frame(rows, game_id):
    return pd.DataFrame([{"id": k, "gameId": game_id, "strength": s, **v} for k, s, v in rows])


def windows(per_game, dates):
    """per_game: columns id, gameId, strength, stats. Returns season/L10/L20 sums for all strengths."""
    stats = [c for c in per_game.columns if c not in ("id", "gameId", "strength")]
    base = per_game.fillna({c: 0 for c in stats}).groupby(["id", "gameId", "strength"])[stats].sum()
    total = base.groupby(level=["id", "gameId"]).sum()
    total["strength"] = "all"
    long = pd.concat([base.reset_index(), total.reset_index()], ignore_index=True)
    even = long[long.strength.isin(["5on5", "ev"])].assign(strength="ev")
    even = even.groupby(["id", "gameId", "strength"], as_index=False)[stats].sum()
    long = pd.concat([long[long.strength != "ev"], even], ignore_index=True)

    games = long[["id", "gameId"]].drop_duplicates()
    games = games.assign(date=games.gameId.map(dates)).sort_values(["id", "date", "gameId"])
    out = []
    for window, n in WINDOWS.items():
        picked = games if n is None else games.groupby("id").tail(n)
        sums = long.merge(picked[["id", "gameId"]]).groupby(["id", "strength"])[stats].sum()
        full = pd.MultiIndex.from_product([picked.id.unique(), STRENGTHS], names=["id", "strength"])
        sums = sums.reindex(full, fill_value=0).reset_index()
        sums["gp"] = sums.id.map(picked.groupby("id").size())
        sums.insert(0, "window", window)
        out.append(sums)
    return pd.concat(out, ignore_index=True)


def load_shifts(path):
    """The shift chart saved for a play-by-play file, or [] if the NHL has none."""
    file = path.parent.parent / "shifts" / path.name
    if not file.exists():
        return []
    d = json.loads(path.read_text())
    teams = (d["homeTeam"]["id"], d["awayTeam"]["id"])
    return [row for row in json.loads(file.read_text())["rows"] if row[1] in teams]  # a few charts have stray rows


def compute_games(paths):
    """The per-game results, which never change once computed: [(teams, goalies, skaters, stints, info)]."""
    shots = score_shots(paths)
    by_game = dict(tuple(shots.groupby("gameId")))
    out = []
    for path in paths:
        d = json.loads(path.read_text())
        shifts = load_shifts(path)
        gid, units = d["id"], {}
        game_shots = by_game.get(gid, shots.iloc[:0])
        t, g = game_rows(d, game_shots, shifts)
        rows = skater_rows(d, game_shots) + onice_rows(d, game_shots, shifts, units)
        # one row per id and strength: small to store, and each Game Score term is counted once
        t, g, per_game = (frame(x, gid).groupby(["id", "gameId", "strength"], as_index=False).sum(min_count=1)
                          for x in (t, g, rows))
        info = {"id": gid, "date": d["gameDate"], "shifts": bool(shifts),
                "score": {d[side]["id"]: d[side]["score"] for side in ("homeTeam", "awayTeam")},
                "end": d.get("gameOutcome", {}).get("lastPeriodType", "REG"),
                "abbrev": {d[side]["id"]: d[side]["abbrev"] for side in ("homeTeam", "awayTeam")},
                "roster": [(p["playerId"], f"{p['firstName']['default']} {p['lastName']['default']}",
                            p["lastName"]["default"], p.get("headshot"), p["positionCode"], p["teamId"])
                           for p in d["rosterSpots"]],
                "units": {key: dict(stats) for key, stats in units.items()}}
        stints = rapm.game_stints(d, game_shots, shifts, plays_of(d))
        out.append((t, goalie_game_score(g), skater_game_score(per_game), stints, info))
    return out


def game_results(year, paths):
    """compute_games for a season, computing only games that are new or changed since the stored run.

    Returns (teams, goalies, skaters, stints) per-game frames and the info of each game in path order.
    """
    file = ROOT / "data" / "season" / f"games-{year}.pkl"
    code = fingerprint([])
    store = pd.read_pickle(file) if file.exists() else {}  # only ever our own output
    if store.get("code") != code:
        store = {"code": code, "stamps": {}, "info": {}, "frames": None}
    stamps = {int(p.stem): stamp(p) for p in paths}
    stale = [p for p in paths if store["stamps"].get(int(p.stem)) != stamps[int(p.stem)]]
    if stale or set(store["stamps"]) != set(stamps):
        new = compute_games(stale) if stale else []
        keep = set(stamps) - {int(p.stem) for p in stale}
        frames = []
        for k in range(4):
            parts = [g[k] for g in new]
            if store["frames"] is not None:
                parts.insert(0, store["frames"][k][store["frames"][k].gameId.isin(keep)])
            # game order, so that sums do not depend on when each game was computed
            frames.append(pd.concat(parts, ignore_index=True).sort_values("gameId", kind="stable", ignore_index=True))
        info = {i: v for i, v in store["info"].items() if i in keep} | {g[4]["id"]: g[4] for g in new}
        store = {"code": code, "stamps": stamps, "info": info, "frames": frames}
        file.parent.mkdir(parents=True, exist_ok=True)
        pd.to_pickle(store, file)
    print(f"{year}: {len(stale)} games computed", flush=True)
    return *store["frames"], [store["info"][int(p.stem)] for p in paths]


def season_rapm(stints, infos, previous):
    """Long rapm rows of a season: prior-informed and vanilla values per player and state.

    previous: the rows of the season before, or None for the first one, which has no prior.
    attrs["lines"], the prior's trend lines, are estimated once, from the first two seasons.
    """
    groups = {r[0]: "D" if r[4] == "D" else "F" for info in infos for r in info["roster"]}
    tired = rapm.back_to_backs([(i["id"], i["date"], tuple(i["abbrev"])) for i in infos])
    vanilla = rapm.fit(stints, groups, tired)
    final, lines = vanilla, None
    if previous is not None:
        lines = previous.attrs["lines"] or rapm.prior_lines(rapm.from_table(previous, "_vanilla"), vanilla)
        final = rapm.fit(stints, groups, tired, rapm.next_prior(rapm.from_table(previous), lines))
    out = rapm.table(final, vanilla)
    out.attrs["lines"] = lines
    out.attrs["lambdas"] = {m: (vanilla[m].attrs["lambda"], final[m].attrs["lambda"]) for m in rapm.MODELS}
    return out


def bios_file(year):
    return ROOT / "data" / "shifts" / f"bios-{year}.json"  # written by download.py


def birth_dates(year):
    path = bios_file(year)
    return {int(i): d for i, d in json.loads(path.read_text()).items()} if path.exists() else {}


def season_tables(year, paths, previous=None):
    team_games, goalie_games, skater_games, stints, infos = game_results(year, paths)
    dates, abbrev, players, last_team, units, surnames = {}, {}, {}, {}, {}, {}
    for info in infos:
        dates[info["id"]] = info["date"]
        abbrev |= info["abbrev"]
        for player, name, surname, headshot, position, team in info["roster"]:
            surnames[player] = surname
            players[player] = (name, headshot, position)
            if info["date"] >= last_team.get(player, ("",))[0]:
                last_team[player] = (info["date"], team)
        for key, stats in info["units"].items():
            total = units.setdefault(key, defaultdict(float))
            for name, value in stats.items():
                total[name] += value
    without_shifts = sum(not info["shifts"] for info in infos)

    if without_shifts:  # their skaters get no ice time, so per 60 values run slightly high
        print(f"{year}: {without_shifts} games without a shift chart")
    teams = windows(team_games, dates)
    goalies = windows(goalie_games, dates)
    teams.insert(0, "abbrev", teams.id.map(abbrev))
    skaters = windows(skater_games, dates)
    skaters.insert(0, "position", skaters.id.map(lambda i: players[i][2]))
    for df in (goalies, skaters):
        df.insert(0, "headshot", df.id.map(lambda i: players[i][1]))
        df.insert(0, "team", df.id.map(lambda i: abbrev[last_team[i][1]]))
        df.insert(0, "name", df.id.map(lambda i: players[i][0]))
    lines = line_table(units, surnames, abbrev, {i: p[0] for i, p in players.items()})
    ratings = season_rapm(stints, infos, previous)
    games = skaters[(skaters.window == "season") & (skaters.strength == "all")].set_index("id").gp
    ratings.insert(0, "window", "season")
    ratings["gp"] = ratings.id.map(games)
    ratings.insert(0, "position", ratings.id.map(lambda i: players[i][2]))
    ratings.insert(0, "team", ratings.id.map(lambda i: abbrev[last_team[i][1]]))
    ratings.insert(0, "name", ratings.id.map(lambda i: players[i][0]))
    before = previous.attrs["war"] if previous is not None else []
    wins, coefficients, history = war.season(skaters, goalies, teams, ratings, before)
    history[-1]["wins"] = {r.id: (r.war, r.gp) for r in wins.itertuples()}
    wins = cards.player(wins, skaters[skaters.window == "season"], [h["wins"] for h in reversed(before)],
                        birth_dates(year), year)
    five = skaters[(skaters.window == "season") & (skaters.strength == "5on5")].set_index("id")
    deployed = cards.usage(stints, (five.toi / games.reindex(five.index)).to_dict())
    for column in cards.USAGE:
        wins[column] = wins.id.map(deployed[column]).where(wins.position != "G")
    cards.goalie(wins, goalies[goalies.window == "season"], goalie_games)
    ratings.attrs["war"] = history  # carried to the next season with the ratings
    coefficients["lambda_ev"], coefficients["lambda_pp"] = (ratings.attrs["lambdas"][m][1] for m in rapm.MODELS)
    teams = cards.team(teams, goalie_games, infos, WINDOWS)
    totals = war.team_war(wins)
    whole = (teams.window == "season") & (teams.strength == "all")
    for column in totals:
        teams.loc[whole, column] = teams.loc[whole, "abbrev"].map(totals[column])
    for df in (teams, goalies, skaters, lines, ratings, wins, coefficients):
        df.insert(0, "season", year * 10000 + year + 1)
    teams.attrs["through"] = max(dates.values())
    return teams, goalies, skaters, lines, ratings, wins, coefficients


def stamp(path):
    """Changes when a game's saved files do."""
    shifts = path.parent.parent / "shifts" / path.name
    return path.stat().st_size, shifts.stat().st_size if shifts.exists() else 0


def fingerprint(paths):
    """Changes when a season's result can change: the calculating code, the models or its game files."""
    h = hashlib.sha1()
    code = [ROOT / "requirements.txt", *(ROOT / "pipeline" / f for f in ("aggregate.py", "onice.py", "rapm.py", "war.py", "cards.py"))]
    bios = [f for f in (bios_file(p.name[:4]) for p in paths[:1]) if f.exists()]
    for file in code + bios + sorted(f for f in (ROOT / "xg").iterdir() if f.is_file()):
        h.update(file.read_bytes())
    for p in paths:
        h.update(f"{p.name} {stamp(p)};".encode())
    return h.hexdigest()[:16]


def cached_season(year, paths, previous=None, chain=""):
    """season_tables, reused from data/season/ while nothing has changed (finished seasons).

    chain: the key of the season before, as its result is this season's prior. Returns (tables, key).
    """
    key = hashlib.sha1((fingerprint(paths) + chain).encode()).hexdigest()[:16]
    file = ROOT / "data" / "season" / f"{year}-{key}.pkl"
    if file.exists():
        return pd.read_pickle(file), key  # only ever our own output
    tables = season_tables(year, paths, previous)
    file.parent.mkdir(parents=True, exist_ok=True)
    for old in file.parent.glob(f"{year}-*.pkl"):
        old.unlink()
    pd.to_pickle(tables, file)
    return tables, key


def main(years):
    results, previous, chain = [], None, ""
    years = sorted(years)
    for year in years:
        start = time.time()
        paths = sorted((ROOT / "data" / "pbp").glob(f"{year}02*.json"))
        if not paths:
            raise SystemExit(f"no games for {year}: run pipeline/download.py first")
        tables, chain = cached_season(year, paths, previous, chain)
        previous = tables[4]  # the RAPM rows
        results.append(tables)
        print(f"{year}: {len(paths)} games in {time.time() - start:.0f}s", flush=True)
    # only the season still being played gains games; keep the CI cache small
    for year in years[:-1]:
        (ROOT / "data" / "season" / f"games-{year}.pkl").unlink(missing_ok=True)
    # the season in progress is held against the previous one, earlier seasons against themselves
    for i, tables in enumerate(results):
        cards.percentiles(tables[5], results[i - 1 if i and i == len(results) - 1 else i][5])
    for i, tables in enumerate(results):
        cards.three_year([r[5] for r in results[i::-1]])
    for group, model in boxwar.add(results).items():
        print(f"box WAR {group}: n={model['n']} alpha={model['alpha']} held out R2 {model['r2_war']:.2f} "
              f"(per 60 {model['r2_rate']:.2f}) MAE {model['mae_war']:.2f} wins")
        print("  " + " ".join(f"{k}={v:.4f}" for k, v in model["coef"].items()), f"intercept={model['intercept']:.4f}")
    picks = highlights(*results[-1][:3], results[-1][0].attrs["through"], results[-1][5])
    frames = {name: pd.concat(parts, ignore_index=True) for name, parts in zip(d1.TABLES, zip(*results))}
    (ROOT / "data" / "d1.sql").write_text(d1.script(frames, picks))
    for name, df in frames.items():
        print(name, df.shape)


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]])
