# xHockey

Advanced NHL statistics, with expected-goals metrics from
[xGoalBoost](https://github.com/vilhohelenius/xGoalBoost) models:
**https://xhockey.pages.dev**

- Teams, skaters and goalies: by season or last 10/20 games, by strength, as totals, per game or per 60
- On-ice and off-ice results, zone starts, forward lines and defense pairs, Game Score
- Regular season only; every column is explained in the Glossary

A non-commercial hobby project, not affiliated with or endorsed by the NHL.
Data comes from the NHL's public APIs and time-on-ice reports.

## Stack

Python in GitHub Actions computes aggregate tables into Cloudflare D1;
Cloudflare Pages Functions render them. A daily GitHub Actions run
(`.github/workflows/update.yml`, 9:00 Finnish time) fetches new games, rebuilds
the tables and writes the changed rows to D1. Add each new season to its
`SEASONS`. The site is published separately with `deploy.yml`; if a change touches
both data and pages, run the data update first.

A game's shift chart is used only if every player's ice time matches the boxscore
within 5 seconds: first the API's chart, else NHL's HTML report.

RAPM (`pipeline/rapm.py`) estimates each skater's effect on expected goals per 60 by ridge regression over
stints, at even strength, on the power play and on the penalty kill, into `rapm_rows`.
WAR (`pipeline/war.py`) turns those ratings, penalties, finishing and goaltending into wins above
replacement (`war_rows`; the season's coefficients are in `war_season`). The site shows them on the WAR tabs
of Players, Goalies and Teams, in Overview cards and explains them at `/methodology`. See `docs/decisions.md`.

Each player has a card at `/player/<id>`, linked from the Players and Goalies tables. `pipeline/cards.py`
computes its percentiles, age and weighted WAR into `war_rows`; birth dates are fetched by `download.py`
into `data/shifts/bios-<year>.json`.

Box WAR (`pipeline/boxwar.py`, experimental) estimates WAR from box score statistics for the season and the
last 10 and 20 games; it is the "Box WAR" tab of Players and Goalies.

A player's card opens on percentiles weighted over three seasons (`?season=` shows one), shows a
skater's competition and teammate usage or a goalie's start by start record, and can be shared as a portrait image drawn in the browser.
`/img/...` passes NHL headshots and logos through our own origin for that.

Each team has a card at `/team/<abbrev>`, linked from the Teams table and the Overview cards. Its league and
division ranks (season and last 10 games) are computed by `pipeline/cards.py` into `team_rows`.

The models in `xg/` are copied unchanged from xGoalBoost (see `xg/SOURCE.md`).

## Validation

Totals were spot-checked against [MoneyPuck](https://moneypuck.com)'s 2025-26
season files: games, goals, shots and ice time agree almost exactly, and
expected goals are close but not identical (different models). No MoneyPuck data
is shown on the site or stored in this repository.

## Run locally

Needs Python 3.13 and Node 24. The first download takes about an hour.

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pipeline/download.py 2024 2025 2026    # play-by-play and shifts, cached in data/
.venv/bin/python pipeline/aggregate.py 2024 2025 2026   # -> data/d1.sql
.venv/bin/python tests/test_aggregate.py
.venv/bin/python tests/test_rapm.py
.venv/bin/python tests/test_boxwar.py
.venv/bin/python tests/test_cards.py
.venv/bin/python tests/test_war.py     # needs data/season from aggregate.py
.venv/bin/python tests/test_highlights.py
.venv/bin/python tests/test_d1.py
.venv/bin/python tests/test_download.py
```

Web app, on the data produced above:

```sh
cd web && npm install
npm run db:local   # load data/d1.sql into the local D1
npm run dev
npm run typecheck && npm test
```

On macOS xgboost needs `brew install libomp`.

## Secrets

No keys or IDs are committed. Use GitHub Actions secrets (`CF_ACCOUNT_ID`,
`CF_API_TOKEN`, `CF_D1_DATABASE_ID`) in CI and `.dev.vars` (gitignored) locally.

The Teams page has a Playoff odds tab (`/teams?tab=odds`) with the same forecast for all 32 teams.

The team card's projected points and playoff odds are read at the daily update from the owner's Morning Hockey
database (`pipeline/odds.py`). Without that database the card is shown without them.

## Daily update

`cron-trigger/` is a Cloudflare Worker that starts the data update every day at 9:03 Helsinki time
(details in `docs/decisions.md`). It can also be started by hand from the Actions tab.

`/teams?tab=chart` and the end of each team page show for-and-against scatter charts of teams and skaters.
