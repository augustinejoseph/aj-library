from http.server import ThreadingHTTPServer
from api.extract import handler
from pathlib import Path
import os

# Local runner reads only APP_CONFIG, matching Next's server-only configuration.
if not os.environ.get("APP_CONFIG") and Path(".env").exists():
    for line in Path(".env").read_text().splitlines():
        if line.startswith("APP_CONFIG="):
            os.environ["APP_CONFIG"] = line.split("=", 1)[1].strip().strip("'")
print("AJ Library extractor listening on http://127.0.0.1:3005/api/extract")
ThreadingHTTPServer(("127.0.0.1", 3005), handler).serve_forever()
