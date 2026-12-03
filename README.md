# xHockey

Advanced NHL statistics: teams, skaters and goalies, with expected-goals metrics
from [xGoalBoost](https://github.com/vilhohelenius/xGoalBoost) models.

Work in progress. A non-commercial hobby project, not affiliated with or endorsed
by the NHL. Data comes from the NHL's public APIs.

## Stack

Python in GitHub Actions computes aggregate tables into Cloudflare D1;
Cloudflare Pages Functions render them.

## Run locally

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pipeline/download.py 2024 2025 2026    # play-by-play, cached in data/
.venv/bin/python pipeline/aggregate.py 2024 2025 2026   # -> data/d1.sql
.venv/bin/python tests/test_aggregate.py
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
