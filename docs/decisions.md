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

## 2026-12-03 — Phase 1: stints and RAPM (`pipeline/rapm.py`)

### Choices

- **Stint:** a run of seconds with the same skaters, goalies, score and period; a faceoff also starts one.
  Events use the existing convention (an event at t belongs to second t−1).
- **States:** `ev` equal skaters (5v5, 4v4, 3v3), `pp` more skaters, both with both goalies in net.
  Short-handed offence is not modelled. `strength()` is unchanged.
- **One regression per state** with an offence and a defence column per skater; target xGF/60 of the
  attacking team, weight = stint seconds. The `pp` model gives power-play offence and penalty-kill defence.
  Defence is an effect on xG *against*: negative is good.
- **Context:** zone of the opening faceoff (on the fly = baseline), home, score difference (−3…3), skater
  counts, back-to-back for both teams, and
  - after a penalty expires during play: a flag for the former power play and one for the former penalty
    kill, until the next faceoff (own reading of the published "after power play, on the fly");
  - a power play that starts on the fly from even strength.
- **Solver:** the normal equations in numpy (`np.linalg.solve`), not `sklearn.Ridge`. Same weighted ridge with
  an unpenalised intercept, exact and deterministic, and each extra λ in cross-validation costs one solve.
- **λ:** 5 folds split by game, weighted squared error, 15 values from 10^2.5 to 10^6. Context columns are
  penalised like players (their samples are large).
- **Prior:** last season's final value through a linear trend, per state, side and F/D. Even-strength forwards
  use the published lines; the other six are fitted (weighted by √TOI) on 2024-25 → 2025-26 vanilla values.
  `# ponytail:` those lines use the second season's own data when rating that season.
  Players without a previous season (or without time on that side) get prior 0.
- **Centering:** after the fit, offence and defence are shifted to a TOI-weighted mean of zero.
  Without this the added priors moved the power-play mean to +0.28.
- 2024-25 has no prior, so its prior-informed and vanilla values are the same.

### Validation

Stints: seconds by team and strength equal `ice_time()` exactly and stint xG sums to the game's xG
(float32 tolerance) — `tests/test_rapm.py` on 20 games; a one-off run over all 3068 games had equal total
seconds in every game. Synthetic recovery: rank correlation above 0.7 required (set bound).

λ: 31623 (`ev`) and 5623 (`pp`) in every season, vanilla and prior-informed; neither on the grid's edge.

Year-to-year correlation (min TOI in both seasons; the 2026-27 minimum is a quarter, as the season is):

| Pair | State, side | n | min | Vanilla | Prior-informed |
| --- | --- | --- | --- | --- | --- |
| 24-25 → 25-26 | ev off | 606 | 200 | 0.52 | 0.64 |
| | ev def | 606 | 200 | 0.36 | 0.47 |
| | pp off | 290 | 50 | 0.28 | 0.42 |
| | pk def | 271 | 50 | 0.13 | 0.20 |
| 25-26 → 26-27 | ev off | 655 | 50 | 0.43 | 0.73 |
| | ev def | 655 | 50 | 0.30 | 0.53 |
| | pp off | 337 | 12 | 0.30 | 0.57 |
| | pk def | 325 | 12 | 0.13 | 0.28 |

The prior-informed numbers are higher partly by construction: the prior is last season's value.

Prior-informed distribution, p1 / p50 / p99 (xG per 60), TOI-weighted mean 0 everywhere:

| | 2024-25 | 2025-26 | 2026-27 |
| --- | --- | --- | --- |
| ev off | −0.34 / −0.03 / 0.38 | −0.36 / −0.04 / 0.45 | −0.30 / −0.03 / 0.39 |
| ev def | −0.26 / 0.00 / 0.32 | −0.32 / 0.00 / 0.33 | −0.26 / 0.01 / 0.30 |
| pp off | −0.90 / −0.15 / 0.79 | −1.02 / −0.21 / 0.91 | −0.88 / −0.17 / 0.81 |
| pk def | −0.85 / 0.02 / 0.93 | −0.87 / 0.01 / 1.00 | −0.71 / −0.02 / 0.81 |

Eye test, 2025-26 even-strength off − def, 500+ min: Kyrou, Spence, MacKinnon, Hagel, Fox, Seider, R. Thomas,
B. Tkachuk, Severson, Novak, McDavid, Wilson. Mostly plausible; single names show the usual RAPM noise.
Penalty-kill values repeat poorly and should be read with care.

### Cost (local; CI is about 2–3 times slower)

| | Before | After |
| --- | --- | --- |
| Cold run, per full season | 76 s | 102–112 s |
| Daily run (8 new games, 2026-27 now) | 3 s | 12 s; about 25 s expected late in the season |
| Season cache, gzipped | 8 MB | 10 MB |
| New D1 rows | – | `rapm_rows` 2659; about 900 change daily |

The first run after merging recomputes everything and creates `rapm_rows`.
