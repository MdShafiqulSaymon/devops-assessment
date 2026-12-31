"""Container health check: python -m app.healthcheck

The final image has no shell or curl, so Python makes the request itself.
"""

import sys
import urllib.request

from app.config import Settings


def is_healthy(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as response:
            return response.status == 200
    except OSError:  # includes refused connections, timeouts and HTTP errors
        return False


if __name__ == "__main__":
    sys.exit(0 if is_healthy(Settings().port) else 1)
