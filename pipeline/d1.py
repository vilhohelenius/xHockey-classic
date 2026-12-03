"""Aggregate tables -> data/d1.sql for Cloudflare D1.

One row per (season, window, team or player); the strengths are packed into a JSON column, zeros left out.
Rows are upserted and an unchanged row is not written, which keeps D1's daily row writes low.
ponytail: a row that disappears from the source stays in D1; clear the table by hand if that ever matters.
"""
import json

# table -> descriptive columns kept outside the JSON
TABLES = {"team_rows": ["abbrev"], "goalie_rows": ["name", "team", "headshot"],
          "skater_rows": ["name", "team", "headshot", "position"],
          "line_rows": ["name", "team", "position"],
          "rapm_rows": ["name", "team", "position"],
          "war_rows": ["name", "team", "headshot", "position"],
          "war_season": []}
KEY = ["season", "window", "id"]


def quote(value):
    if value is None or value != value:  # NaN
        return "NULL"
    return "'" + value.replace("'", "''") + "'" if isinstance(value, str) else str(int(value))


def pack(df, info):
    stats = [c for c in df.columns if c not in [*KEY, *info, "strength", "gp"]]
    df = df.fillna({c: 0 for c in stats}).round({c: 4 for c in stats})
    packed = {}
    for r in df.to_dict("records"):
        row = packed.setdefault(tuple(r[k] for k in KEY), {**{c: r[c] for c in [*KEY, *info, "gp"]}, "data": {}})
        row["data"][r["strength"]] = {c: r[c] if isinstance(r[c], str) or r[c] != int(r[c]) else int(r[c]) for c in stats if r[c]}
    for row in packed.values():
        row["data"] = json.dumps(row["data"], separators=(",", ":"), sort_keys=True)
    return list(packed.values())


def upserts(table, info, df):
    values = [*info, "gp", "data"]
    columns = ", ".join(f'"{c}"' for c in [*KEY, *values])
    yield (f'CREATE TABLE IF NOT EXISTS {table} (season INTEGER, "window" TEXT, id INTEGER, '
           f'{"".join(f"{c} TEXT, " for c in info)}gp INTEGER, data TEXT, '
           'PRIMARY KEY (season, "window", id)) WITHOUT ROWID;')
    update = ", ".join(f"{c} = excluded.{c}" for c in values)
    changed = " OR ".join(f"{c} IS NOT excluded.{c}" for c in values)
    for row in pack(df, info):
        yield (f"INSERT INTO {table} ({columns}) VALUES ({', '.join(quote(row[c]) for c in [*KEY, *values])}) "
               f'ON CONFLICT (season, "window", id) DO UPDATE SET {update} WHERE {changed};')


def script(frames, cards):
    """frames: {table: aggregate frame with an id column}; cards: the highlights frame."""
    lines = [line for table, info in TABLES.items() if table in frames for line in upserts(table, info, frames[table])]
    # The cards are a few dozen rows: replaced as a whole.
    lines += ["DROP TABLE IF EXISTS highlights;",
              f"CREATE TABLE highlights ({', '.join(cards.columns)});"]
    lines += [f"INSERT INTO highlights VALUES ({', '.join(quote(v) for v in row)});" for row in cards.itertuples(index=False)]
    return "\n".join(lines) + "\n"
