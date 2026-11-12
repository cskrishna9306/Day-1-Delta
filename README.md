# Day-1-Delta
A simple application to measure IPO pop

Nasdaq IPO calendar → Yahoo Finance / Alpha Vantage prices → precomputed pops → static site.

## How It Works

Every pop is the percent return from the **IPO offer price**, measured from the
first actual trade:

| Horizon | Price used |
|---|---|
| `pop_open` | Opening trade (daily open) |
| `pop_1m` | Close after 1 trading minute (needs 1m bars: IPOs under ~28 days old) |
| `pop_5m` | Close after 5 trading minutes (needs 5m bars or finer: under ~58 days) |
| `pop_30m` | Close after 30 trading minutes (needs 5m bars or finer: under ~58 days) |
| `pop_1h` | Close after 1 trading hour |
| `pop_5h` | Close after 5 trading hours (spills into day two for afternoon listings) |
| `pop_1d` | Day-one close |
| `pop_1w` | Close of the fifth trading day |

Each source supplies something the others can't:

- **Nasdaq IPO calendar** (no key): which companies listed, when, and at what offer price.
- **Yahoo Finance** (no key): daily bars for every IPO, and intraday bars for IPOs
  under ~730 days old (1m under ~28 days, 5m under ~58 days, 60m otherwise).
  Horizons finer than the available bars are left empty, never approximated.
- **Alpaca** (optional, **free key**): 1-minute bars from the consolidated (SIP) feed
  back to 2016, for every IPO's first two trading days. When `ALPACA_API_KEY` and
  `ALPACA_API_SECRET_KEY` are set it is the first choice for intraday bars, and a run
  upgrades any stored coarser bars to 1-minute without refetching daily prices.
- **Alpha Vantage** (optional, **premium key required**): 5m bars for older IPOs, so
  they also get `pop_1h` and `pop_5h`. Historical intraday (`month=`) is a premium
  endpoint; free keys are refused. Without one, those horizons stay empty.

Prices are split-unadjusted so they stay comparable to the offer price. Yahoo's
zero-volume placeholder bar at the offer price on IPO day is dropped. If the first
intraday bar disagrees with the daily open by over 2% (Yahoo sometimes omits the
opening bar), the hourly pops are left empty and `intraday_open_mismatch` is set.
Statistics exclude tickers flagged `ticker_reuse_suspect`.

Each IPO also gets a `sector` and `industry` from its Yahoo Finance company profile
(GICS-like names such as Technology or Healthcare). A profile only counts when its
company name matches the IPO's, so a ticker later reused by another company doesn't
lend it its sector; unmatched IPOs have a null sector. `sector_stats` in
`pops.json` holds the same count, mean, median and P95 per sector, with null-sector
IPOs under "Unknown".

## Run

Requires Python 3.14 and [uv](https://docs.astral.sh/uv/).

```sh
uv sync
cp .env.example .env   # optional: add ALPHAVANTAGE_API_KEY
uv run python -m src.main                      # last 5 years, deals >= $50M, no SPACs
uv run python -m src.main --symbols ARM,CRCL   # a subset
uv run python -m src.main --skip-fetch         # recompute pops from fetched data
```

Reruns reuse cached API responses and existing price files; pass `--refresh` to
refetch.

## Outputs

| Path | Contents |
|---|---|
| `data/pops.json` | All computed output, served by the site: `generated_at`, `horizons`, `stats` (count, mean, median, P95 per horizon), `ipos` |
| `data/ipos.csv` | The IPO universe after filters |
| `data/daily/<SYMBOL>.csv` | Daily bars around the IPO |
| `data/intraday/<SYMBOL>.csv` | Intraday bars for the first two trading days |
| `data/fetch_status.csv` | Per-ticker outcome of the last fetch |
| `data/cache/` | Raw API responses (gitignored) |

## Development

```sh
task check   # ruff lint, format check, and tests
```
