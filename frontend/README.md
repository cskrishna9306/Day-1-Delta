# IPO Pop: frontend

A static site built with React, TypeScript and Vite. Charts use D3 scales and paths
rendered by React, and the company search uses Headless UI's Combobox.

```sh
npm install
npm run dev      # local preview; uses made-up sample data if public/data/ipos.json is missing
npm run build    # static site in dist/
```

## Data

The site reads a single file, `data/ipos.json`, from its own origin. It makes no
other requests. Production builds carry a Content-Security-Policy that blocks
any request outside the site's origin, and fonts are bundled.

`npm run data` (also run automatically before `dev` and `build`) writes
`public/data/ipos.json` from the tracker's output:

| Source | Used for |
| --- | --- |
| `../data/pops.json` | every pop figure, the flags, sectors, and the stats (mean, median, P95), overall and per sector |
| `../data/daily/{SYM}.csv` | the 1-week line (rows before `first_trade_date` are dropped) |
| `../data/intraday/{SYM}.csv` | the 1 hr, 5 hr and 1 day lines |

The site computes no figures itself; the CSVs only give the lines their shape.
A null pop shows as "—" and that window's line isn't drawn. Rows flagged
`ticker_reuse_suspect` are dropped, and a row flagged `intraday_open_mismatch`
keeps its figures but loses its intraday line.

If `../data/pops.json` is missing, the existing `public/data/ipos.json` is kept.
That's how Amplify builds work: it doesn't run the tracker.

## Updating the deployed site

```sh
uv run python -m src.main         # from the repo root: fetch + compute
cd frontend && npm run data       # refresh public/data/ipos.json
git add public/data/ipos.json && git commit -m "Update IPO data"
```

Amplify builds from `amplify.yml` at the repo root: `npm ci && npm run build` in
`frontend/`, publishing `dist/`.
