# Decisions: RAPM, WAR, Box WAR, player and team cards

Chronological log. HockeyStats' public methodology pages are the reference; nothing is scraped or copied.

## 2026-12-03 — Phase 0: baseline and data

### Measured

| | |
| --- | --- |
| Games | 2024-25: 1312, 2025-26: 1312, 2026-27: 444 (to 2026-12-02); every one has a verified shift chart |
| Play-by-play + shifts | about 190 MB per season, 450 MB now (Actions cache limit 10 GB) |
| Aggregation, no cache | about 180 s locally (76 + 76 + 25), about 7 min in CI |
| Aggregation, per-game cache | about 3 s locally; whole `update.yml` run about 1.5 min |
| Model scoring (`score_shots`) | 1–4 s per season |
| D1 rows | team 288, goalie 840, skater 7977, line 2515 |
| Local D1 file | 51 MB (free plan limit 500 MB per database) |

D1 free plan (developers.cloudflare.com/d1/platform/limits and /pricing, read 2026-12-03): 5M rows read and
100k rows written per day, 500 MB per database, 2 MB per row, 100 kB per SQL statement. An indexed column
costs one extra written row per write.

### Season coverage: the three current seasons (option A)

- RAPM: 2024-25 vanilla (no prior), 2025-26 and 2026-27 chained priors. The first season is a parameter.
- Older data is available: a sample of games from 2010, 2015, 2018, 2021 and 2023 had play-by-play with
  coordinates for every unblocked shot and an API shift chart; 12 of 15 charts matched the boxscore
  within 5 s (the rest may match the HTML report, not tested).
- Cost of extending: about 20 min of downloading and 190 MB per season. Before 2021-22 the shooting side has
  to be inferred (`features._inferred_signs`), and xGoalBoost reports that rebound and play-stopped rates
  are off for 2017–22.
- Not done: a bulk download needs the owner's approval. Revisit after the WAR validation.

### xG models

- `score_shots()` returns `xg` and `xg_goalie` for all 261,329 unblocked attempts of the three seasons.
- xGoalBoost trained the models on 2023-24 to 2025-26 play-by-play (the outcome models' README says
  "2023-26"), so 2024-25 and 2025-26 are in-sample here and their xG looks slightly better than it is.
  The methodology page must say so.
- `xg/adjust.py` uses out-of-fold xG only to fit the score/venue factors in xGoalBoost; the out-of-fold file
  is not vendored and the pipeline does not use it.

### API fields

| Need | Source |
| --- | --- |
| Birth date | `api-web/v1/player/{id}/landing` → `birthDate` (also in `roster/{team}/current`); fetch once per player, cache |
| Game result | play-by-play already cached: `homeTeam.score`, `awayTeam.score`, `gameOutcome.lastPeriodType` (REG/OT/SO) |
| Points | derived: win 2, OT or SO loss 1; checked against `api-web/v1/standings/now` (`points`, `leagueSequence`) |
| Divisions | `web/functions/_shared/divisions.ts`; `standings.divisionName` for a check |

No new downloads are needed for results.

### Storage plan

All new tables use the existing `d1.py` format, key `(season, window, id)` with `window = 'season'`, so no
second write path and no extra index:

| Table | id | info columns | `data` |
| --- | --- | --- | --- |
| `rapm_rows` | player | name, team, position | `ev`, `pp`, `pk`: off, def, off_vanilla, def_vanilla, toi |
| `war_rows` | player | name, team, headshot, position, group | `all`: six components, WAR, TOI by state, replacement rates, percentiles and their pool size |
| `war_season` | 0 | – | goals per win, replacement rates, lambdas |

Player cards read by primary key (`season IN (...) AND window = 'season' AND id = ?`): a few rows per view.
Estimated size: about 2,000 rows per season per player table. Only the running season changes daily, so about
2,000 written rows a day against the 100,000 limit.

### Run time plan

Finished seasons are cached with the same fingerprint idea as `cached_season()`; the prior chain makes season
t depend on the result of t−1. Stints are per game and go into the per-game cache; only the ridge fit of the
running season is redone daily. Estimate (not measured): 1–3 min more per daily run.

### Workflow

One branch and pull request per phase. Phases 1–3 depend on each other and nothing is merged by the agent, so
each branch starts from the previous one.
