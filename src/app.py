# Import standard packages
import argparse
from datetime import date

# Import third-party packages
import pandas as pd

# Import custom packages
from src.config import Config
from src.fetcher import Fetcher
from src.pops import Pops
from src.sources.alpaca import Alpaca
from src.sources.alphavantage import AlphaVantage
from src.sources.nasdaq import Nasdaq
from src.sources.sectors import Sectors


class App:
    """
    Routine responsible for building the IPO universe and fetching its prices.
    """

    def parse_args(self, config: Config) -> argparse.Namespace:
        """
        Routine responsible for parsing application options.
        """
        today = date.today()
        parser = argparse.ArgumentParser(
            description="Fetch IPOs and the stock prices around their IPO dates."
        )
        parser.add_argument(
            "--start",
            default=f"{today.year - config.lookback_years:04d}-{today.month:02d}",
            help="First month, YYYY-MM (default: LOOKBACK_YEARS ago)",
        )
        parser.add_argument(
            "--end",
            default=today.strftime("%Y-%m"),
            help="Last month, YYYY-MM (default: this month)",
        )
        parser.add_argument(
            "--symbols", help="Comma-separated tickers to restrict the run to"
        )
        parser.add_argument(
            "--limit", type=int, help="Only fetch the N most recent IPOs"
        )
        parser.add_argument(
            "--include-spacs", action="store_true", help="Keep blank-check companies"
        )
        parser.add_argument(
            "--refresh",
            action="store_true",
            help="Ignore cached responses and existing price files",
        )
        parser.add_argument(
            "--skip-fetch",
            action="store_true",
            help="Only recompute pops from previously fetched prices",
        )
        return parser.parse_args()

    def run(self) -> None:
        """
        Routine responsible for fetching prices and precomputing the pops.
        """
        config = Config.load()
        args = self.parse_args(config)
        config.data_dir.mkdir(parents=True, exist_ok=True)
        if not args.skip_fetch:
            self.fetch(config, args)
        Pops(config).build()

    def fetch(self, config: Config, args: argparse.Namespace) -> None:
        """
        Routine responsible for fetching every IPO and recording each outcome.
        """
        ipos = Nasdaq(config).universe(
            args.start, args.end, args.include_spacs, args.refresh
        )
        if args.symbols:
            wanted = {symbol.strip().upper() for symbol in args.symbols.split(",")}
            ipos = ipos[ipos["symbol"].isin(wanted)]
            if missing := wanted - set(ipos["symbol"]):
                print(f"Not in the IPO calendar for this range: {sorted(missing)}")
        if args.limit:
            ipos = ipos.sort_values("priced_date", ascending=False).head(args.limit)
        ipos.to_csv(config.data_dir / "ipos.csv", index=False)

        alphavantage = AlphaVantage(config) if config.alphavantage_key else None
        if alphavantage is None:
            print(
                "ALPHAVANTAGE_API_KEY not set: IPOs over ~2 years old get daily only."
            )

        alpaca = Alpaca(config) if config.alpaca_key and config.alpaca_secret else None
        if alpaca is None:
            print("ALPACA_API_KEY not set: 1-minute bars only for IPOs under ~28 days.")

        fetcher = Fetcher(config, alphavantage, args.refresh, alpaca)
        results = []
        for index, (_, ipo) in enumerate(ipos.iterrows(), 1):
            try:
                result = fetcher.fetch(ipo)
            except Exception as error:
                # One bad ticker shouldn't end a run over hundreds of IPOs.
                result = {
                    "symbol": ipo["symbol"],
                    "priced_date": ipo["priced_date"].date(),
                    "status": "error",
                    "note": repr(error),
                }
            results.append(result)
            detail = result.get("intraday_source") or result.get("note") or ""
            print(
                f"[{index}/{len(ipos)}] {result['symbol']:<6} {result['status']} {detail}"
            )

        status = pd.DataFrame(results)
        status.to_csv(config.data_dir / "fetch_status.csv", index=False)
        print(f"\nDone. Status counts:\n{status['status'].value_counts().to_string()}")

        Sectors(config).fetch(
            ipos[["symbol", "company"]].to_dict("records"), args.refresh
        )
