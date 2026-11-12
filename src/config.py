# Import standard packages
from pathlib import Path

# Import third-party packages
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Config(BaseSettings):
    """
    Configuration settings for the IPO data sources and fetch outputs.
    """

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env",
        extra="ignore",
        populate_by_name=True,
        str_strip_whitespace=True,
        env_ignore_empty=True,
    )

    # Nasdaq requires a browser-like User-Agent or it hangs the request.
    nasdaq_url: str = Field(
        default="https://api.nasdaq.com/api/ipo/calendar", validation_alias="NASDAQ_URL"
    )
    user_agent: str = Field(
        default="Mozilla/5.0 (Day-1-Delta IPO research)", validation_alias="USER_AGENT"
    )

    # Optional premium key for intraday bars older than Yahoo's 730-day window;
    # historical intraday is refused on Alpha Vantage's free tier.
    alphavantage_key: str = Field(
        default="", validation_alias="ALPHAVANTAGE_API_KEY", repr=False
    )
    alphavantage_url: str = Field(
        default="https://www.alphavantage.co/query",
        validation_alias="ALPHAVANTAGE_URL",
    )

    # Optional free keys for 1-minute SIP history back to 2016, the finest source
    # for every IPO's first trading days (https://alpaca.markets).
    alpaca_key: str = Field(default="", validation_alias="ALPACA_API_KEY", repr=False)
    alpaca_secret: str = Field(
        default="", validation_alias="ALPACA_API_SECRET_KEY", repr=False
    )
    alpaca_url: str = Field(
        default="https://data.alpaca.markets/v2", validation_alias="ALPACA_URL"
    )

    # Skip micro-caps by default; their thin books distort the pop statistics.
    min_deal_size: float = Field(
        default=50_000_000, ge=0, validation_alias="MIN_DEAL_SIZE"
    )
    lookback_years: int = Field(default=5, ge=1, validation_alias="LOOKBACK_YEARS")
    data_dir: Path = Field(
        default=Path(__file__).resolve().parents[1] / "data",
        validation_alias="DATA_DIR",
    )

    @property
    def cache_dir(self) -> Path:
        """
        Routine responsible for locating the raw API response cache.

        Returns:
            Path: Directory holding cached API responses.
        """
        return self.data_dir / "cache"

    @classmethod
    def load(cls) -> "Config":
        """
        Routine responsible for loading validated application settings.

        Returns:
            Config: Settings loaded from the environment and .env file.
        """
        return cls()
