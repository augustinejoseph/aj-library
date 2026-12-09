"""Development-only request adapter; no listener or background process."""

import json
import sys
from api.extract import execute

try:
    result = execute(json.load(sys.stdin))
except ValueError as error:
    result = {"error": str(error), "status": 422}
except Exception:
    result = {
        "error": "Book processing was interrupted. It will be retried.",
        "status": 503,
    }
print(json.dumps(result))
