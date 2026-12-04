"""Development-only request adapter; no listener or background process."""

import json
import sys
from api.extract import execute

try:
    result = execute(json.load(sys.stdin))
except ValueError as error:
    result = {"error": str(error)}
except Exception:
    result = {
        "error": "Book processing failed. The file may be malformed, protected, or unsupported."
    }
print(json.dumps(result))
