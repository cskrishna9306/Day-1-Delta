# Import standard packages
import sys

# Import third-party packages
import requests
from pydantic import ValidationError

# Import custom packages
from src.app import App


def main() -> None:
    """
    Main function to run the application and handle shutdown.
    """
    try:
        App().run()
    except KeyboardInterrupt:
        pass
    except ValidationError:
        # Validation errors may include the API key; keep their inputs out of logs.
        print("Error: Invalid configuration. Check .env.", file=sys.stderr)
        raise SystemExit(1)
    except (ValueError, OSError, requests.RequestException) as error:
        print(f"Error: {error}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
