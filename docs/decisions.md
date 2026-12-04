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

## 2026-12-03 — Phase 2: WAR (`pipeline/war.py`)

### Choices

- **Components** (goals above average): `ev_off`, `ev_def`, `pp_off`, `pk_def` = RAPM per 60 × ice time of that
  state (defence sign flipped); `pen`; `shoot`. Goalies: `xga − goals` from `goalie_rows` (`xg_goalie`).
- **Penalties:** (drawn − taken) × 2 minutes, against the position group's average per minute of ice time.
  `# ponytail:` every penalty counts as two minutes. Value of a minute = net goals of power plays per
  power-play minute, pooled over up to three seasons (about 0.11, as published).
- **Shooting:** goals − ixG at `ev`, `pp`, `pk` separately, ixG scaled to the league's goals at each strength so
  the league sums to zero. These use the `strength()` convention (6v5 counts as `ev`), unlike RAPM.
  Empty-net situations that the existing skater rows include stay in.
- **Shooting is in every skater's WAR, defencemen included.** HockeyStats' card description leaves finishing
  out of a defenceman's total; the six-component sum is simpler and checkable. Open to change.
- **Replacement level:** within each team and position group by ice time per game (ranks as in the table of the
  published method). The rate of a component is the TOI-weighted goals above average per second of all
  replacement players, pooled over up to three seasons, separately for F and D. Penalties use the all-strength
  rank, shooting the even-strength rank. Goalies: third or lower on the team by games.
  `# ponytail:` a traded player is ranked on the last team with the whole season's ice time.
- **Goals per win:** Pythagorean W% = GF^k/(GF^k+GA^k), k = 2.022, has slope k/(4g) at GF = GA = g, so one win
  costs 4g/k goals (g = goals per team and game without empty nets and shootouts).
- **Position group** is not stored: `position` D, G, otherwise forward.
- The earlier seasons' penalty and replacement sums travel with the RAPM ratings (`attrs["war"]`), so the season
  cache chain covers them.

### Validation

| Check | 2024-25 | 2025-26 | 2026-27 (partial) |
| --- | --- | --- | --- |
| Components sum to WAR | yes | yes | yes |
| Goals per win | 5.56 | 5.71 | 5.83 |
| Replacement skaters (EV rank), mean WAR | 0.008 | −0.009 | −0.006 |
| Percentile of 0 WAR (200+ min; 50+ in 2026-27) | 31 | 34 | 38 |
| Team WAR vs points/82, R² | 0.80 | 0.85 | 0.86 |
| Total WAR, skaters / goalies | 448 / 173 | 457 / 122 | 154 / 31 |

- **Goals per win is above the expected 4.9–5.4.** The formula reproduces the published table's upper end at
  5.5 goals per game; these seasons score 5.6–5.9 without empty nets, so a win costs more goals.
- R² is likely optimistic: the xG models were trained on these seasons, and team totals contain the shooting
  and goaltending that decide games. The published 0.82 is for 2007–21.
- Goalie WAR before replacement equals `xga − gsax_goals` exactly (`tests/test_war.py`).

Eye test (2025-26): forwards MacKinnon, McDavid, J. Robertson, Caufield, Celebrini, Kucherov, Draisaitl at the
top; defencemen Schaefer, Werenski, Seider, Bouchard, Q. Hughes, Fox; goalies L. Thompson, Sorokin, Swayman,
Vasilevskiy. Plausible. Not compared against another site's WAR lists. Full top/bottom lists are in the PR.
Shooting has the widest spread of the components (sd 0.58 wins vs 0.51 for EV offence), so WAR leans on
finishing, a known weakness of the published method too.

Cost: WAR adds under a second per season. New D1 rows: `war_rows` 2939 and `war_season` 3; about 900 change
on a day with games (estimate).

## 2026-12-03 — Phase 3: WAR tabs, methodology page, cards

### Choices

- A **WAR tab** on Players, Goalies and Teams. Players and goalies join `war_rows` by id (about 1000 more rows
  read per view of that tab only). Team sums are computed in the pipeline into `team_rows` (season, all).
- Values only for window `season` and strength `all`, otherwise "–". The tab therefore opens at All strengths,
  also on Teams (whose default is 5on5).
- **Per 82** is a separate column (`WAR/82`), not a new view: the existing views would also rescale every other tab.
- RAPM defence is shown with its sign flipped so that positive is better, like every WAR component.
- Overview section "Wins above replacement": most WAR, best EV defence, best RAPM (at least a quarter of the
  most even-strength ice time).
- `/methodology` is linked from the Glossary and from the note above the WAR tables, not from the menu.
- Column tooltips and the Glossary come from `stats.ts` as before.
- Team WAR counts a traded player for the latest team. `# ponytail:`

### Validation

All Python tests, `npm run typecheck` and `npm test` (10) pass; the new upsert tables are covered by
`tests/test_d1.py`, which loops over all tables. Rendered locally: Players WAR at 1280 px light, Teams WAR
at 375 px dark, Overview at 1280 px dark, Methodology at 375 px light. Not every page was checked in every
width and theme.

## Phase 4: player cards (2026-12-03)

| Decision | Alternatives | Why |
|---|---|---|
| Card values live in `war_rows` (age, `war3`, `cmp_n`, `pct_*`, `toi_5v5`, `g60`, `a160`, `role_rank`) | a separate card table | same key and rows; no extra rows written, one lookup per season |
| Percentile = share of the comparison group the player beats; group = forwards or defensemen with over 200 min at 5on5 **in the same season** | latest season's group for every season | a past season is compared with its own peers and never changes later. Everyone gets a percentile; under the limit the card warns |
| Percentiles are of season WAR and parts (totals, not rates) | per 60 or per game | matches the values shown beside them; a player who played little sits near the middle |
| Weighted WAR/82 = (3·WAR₀ + 2·WAR₁ + 1·WAR₂) / (3·GP₀ + 2·GP₁ + 1·GP₂) · 82 | average of per 82 rates | short seasons weigh by what was played. Not a projection |
| Age on 1 October of the season; birth dates from `stats/rest/en/{skater,goalie}/bios` | one `player/{id}/landing` request per player | about 25 requests a season instead of about a thousand |
| Role = even strength ice time rank in the team's position group: F 1-3 1st line ... 10-12 4th, D 1-2 1st pair ... 5-6 3rd; others "depth" | actual line combinations | ranks already exist from WAR. A player's rank is for the team they last played for |
| Goalie card: raw shot stopping, danger and rebound values from `goalie_rows`, no percentiles | goalie percentiles | the spec asks for values; goalie samples are small |

Validation: unit test for peer group, range, monotonicity (`tests/test_cards.py`); card render test in
`npm test`; cards viewed for a forward, a defenseman, a goalie and a one game player (1280 and 375 px,
light and dark; not every combination for every player). Peer groups this season: 346 forwards, 197
defensemen. No missing ages in the current season after the paging fix. No added D1 rows; the rows
written daily are the same current-season `war_rows` as before.

## Phase 5: team cards (2026-12-03)

| Decision | Alternatives | Why |
|---|---|---|
| Card values (`c_*`), ranks (`r_*`, `d_*`) and `pts` are extra values in the all strengths part of `team_rows` | a new table | same rows, which change daily anyway; no added D1 row writes |
| For and against are ranked per 60 minutes | totals | totals depend on games played. The same numbers are in the Teams table's per 60 view |
| Points rank: points percentage, then regulation wins, regulation + overtime wins, wins | full NHL tie break rules | matches the NHL's league and division order for 2024-25 and 2025-26. ponytail: head to head and goal differential are not applied |
| Goaltending = sum of xGA minus goals allowed over the games each goalie dressed for the team | latest team of each goalie; team xGA minus GA | exact for traded goalies; same empty net and shootout exclusions as GSAx |
| Last 10 is the comparison to the season | last 20 | as the spec says |
| Division lists are repeated in `cards.py` | generate one from the other | 4 lines; a test compares them with `divisions.ts` |
| Rank colour: top 10 filled, bottom 10 dashed, number always shown | red and green scale | readable without colour |

Validation: points, league rank and division rank equal the NHL standings for all 32 teams in 2024-25 and
2025-26 (`api-web.nhle.com/v1/standings`, checked by hand, not in the test suite). All 32 cards for the three
seasons return 200 without NaN or undefined. Screenshots viewed: 1280 px light and 375 px dark (tables
scroll sideways at 375 px). A team card reads the season's team rows and about 900 `war_rows`.

## Phase 6: Box WAR (2026-12-03)

Own design; HockeyStats' page could not be read and nothing here claims to match it.

| Decision | Alternatives | Why |
|---|---|---|
| Target: total WAR per 60; weighted ridge, alpha by 5 fold GroupKFold by player; F and D apart | one model per component; elastic net | fewest moving parts; components can follow if the tab proves useful |
| Value computed from a window's sums | per game values summed by `windows()` | the model is linear in counts and ice time, so both give the same number (unit test) |
| Trained on finished seasons only | refit daily with the current season | past rows never change (no daily D1 rewrites); the current season is out of sample |
| No faceoffs for defensemen | all inputs for both | they hardly take any, and the coefficient came out as noise (0.29 per faceoff won) |
| Goalies: the WAR formula on the window's GSAx with that season's replacement level | a goalie model | nothing to learn: goalie WAR is already a formula of GSAx |
| Separate tab, marked experimental | columns on the WAR tab | the WAR tab is season only; Box WAR has windows. Defense is seen poorly |

Validation (held out by player, in season WAR): forwards n=933, R² 0.81, MAE 0.38 wins; defensemen n=508,
R² 0.55, MAE 0.49 wins. R² per 60: 0.76 and 0.49. Predicting WAR without the shooting component: R² 0.59 and
0.44, so a large part of the headline figure is finishing, which the inputs contain directly. Goalie Box WAR
equals goalie WAR on the season window. Coefficients are printed by every `aggregate.py` run; they include
negative ones for individual xG and shots that offset goals (correlated inputs), so single coefficients
should not be read as the value of an action.

## Owner review before release (2026-12-03)

| Decision | Alternatives | Why |
|---|---|---|
| Finishing stays in every skater's WAR; a defenseman's total percentile leaves it out | drop it from WAR | HockeyStats keeps it in the model and drops it only in the card's defenseman total |
| Goals per win stays at 5.56-5.83 | force 4.9-5.4 | the range is HockeyStats' table for lower scoring seasons; same formula |
| The season in progress is compared with the previous season, finished seasons with themselves (replaces phase 4) | same season; two seasons pooled | too few players early in a season |
| Percentiles of WAR parts per 82 games | totals | totals of a partial season cannot be compared with full ones |
| Line rows carry "id:name" pairs inside their data | new column | no D1 schema change by hand |

Limitation: between a season's end and the next one's first games, the finished season is still compared with
the one before it.

## 84 game pace, name search, comparison groundwork (2026-12-03)

WAR rates are per 84 games (was 82) in every season, so that seasons compare; the schedule grew in 2026-27.
Column keys (`war82`, `box_war82`) are unchanged to keep old links working.

`/compare` (up to five skaters, goalies or teams) shows small cards and then one row per pick for each
measure, because five full cards do not fit a phone. Bar length follows the percentile or league rank, else the
value (longer is better, also for goals against); the star marks the best. Everything comes from existing rows.

## Skater summary card (2026-12-03)

- Default is the 3-season weighted view (weights 3, 2, 1 times games; per 60 values and usage times 5on5
  time). Percentiles are computed in the update run against the same comparison group as the single season.
- Competition and Teammates: average 5on5 ice time per game of opponents and linemates, weighted by shared
  time. Based on ice time, not on WAR or RAPM, so a rating never feeds its own context. Neutral colour:
  they describe deployment, not skill.
- The share image is drawn on a canvas from the page's own DOM and styles, so it follows the theme and no
  server renderer or dependency is needed. NHL assets send no CORS header, hence the `/img` proxy,
  restricted to headshot and logo paths.

## Goalie summary card (2026-12-03)

- Compared with goalies with 1500+ minutes in net; ranked rates: WAR/60, saved above expected per 60 (even
  strength, penalty kill) and per shot by danger, rebounds below expected per unblocked shot.
- A start is any appearance of 30+ minutes. Quality: saved above expected > 0; excellent: >= 1.5; bad:
  <= -1.5; consistency: spread of per start saved above expected per 60. The 1.5 limits are provisional.

## Team summary card (2026-12-03)

- Replaces the page header; tiles coloured by league rank. The WAR top 5 became a table of every player by part.
- The record is shown as points and games: the data holds no overtime loss split for the header.

## Clinched playoff spots (2026-12-03)
- A simulated share never reads 100%. The playoff odds do once the NHL standings mark the spot clinched
  (`clinchIndicator` x, y, z or p), read by the daily update.

## Playoff odds tab (2026-12-03)
- `/teams?tab=odds` shows the stored forecast for all 32 teams: wild card tables by conference (ordered by
  projected points) and bars round by round. The simulation stays in Morning Hockey.
- No draft odds, risers or in-game updates.

## Playoff forecast (2026-12-03)

- Taken from the owner's Morning Hockey season simulation (`season_sim`), not computed here. `pipeline/odds.py`
  reads that D1 database with the sync's token and stores one row per team. A failure keeps the old forecast.
- The pie and the likely opponents are a page section, not part of the card or its share image.
- Opponents come from `season_sim_opponents`. Only the first round is shown: the five likeliest, as a share of
  all simulations, next to the share missing the playoffs. A half written source is ignored.

## Daily update trigger (2026-12-03)
- A Cloudflare Worker (`cron-trigger/`) dispatches `update.yml` at 9:03 Helsinki; GitHub's own schedule was
  removed as unreliable. Its cron runs at 06:03 and 07:03 UTC and the Worker picks the one that is 9 in Helsinki.
- Deploy: `web/node_modules/.bin/wrangler deploy -c cron-trigger/wrangler.toml`. Secret `GITHUB_TOKEN`: a
  fine-grained token for this repo, Actions read and write. When it expires the updates stop.

## For and against charts (2026-12-04)
- Teams > Chart (all teams) and the last section of a team page (its skaters, with headshots). Server drawn SVG;
  app.js fetches `?fragment=1` and swaps the section, so a filter change runs one query and no page reload.
- Per 60. Dashed lines are the ice time weighted average of the points shown. Score and venue adjustment exists
  only for teams, at 5on5, for xG and attempts. No playoffs or date range: the data has neither.
- Skater ice time limit: 100 min (20 on special teams) for the season, none for L10/L20.

## Overview dashboard (2026-12-04)
- Replaces the card grid: four headline tiles, tabbed leader lists, hot and cold shooters, team finishing, risers
  and fallers, playoff race, a half height for-and-against chart and a "More" row. Tabs are radio buttons, no JS.
- The lists stay computed in `pipeline/highlights.py`. The page also reads that season's 32 standings and 32
  forecast rows (chart, finishing table, playoff race), so no schema change beyond `highlights`, which each sync
  recreates (new column `headshot`).
- Every "Full list" link opens its table sorted by the listed number. New columns for that: team PTS, GF%-xGF%,
  PDO and G-xGF, goalie Reb +/-.

## Repository renamed (2026-12-04)
- The repository is now `vilhohelenius/xHockey-classic`; the name `xHockey` is reserved for a combined app, so nothing may
  rely on GitHub's redirect. The site, Pages project and D1 database keep their names.
