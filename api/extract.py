from http.server import BaseHTTPRequestHandler
import hashlib
import hmac
import json
import os
import time
import urllib.request
from extractor.core import inspect, open_book, extract, make_epub


# Imported by local runner too; neither entrypoint accepts unsigned extraction work.
def config():
    return {**os.environ, **json.loads(os.environ.get("APP_CONFIG", "{}"))}


def transfer(url, body=None, mime=None):
    request = urllib.request.Request(
        url,
        data=body,
        method="PUT" if body is not None else "GET",
        headers={"Content-Type": mime} if mime else {},
    )
    with urllib.request.urlopen(request, timeout=240) as response:
        return response.read(104857601) if body is None else None


def execute(payload):
    data = transfer(payload["download"])
    if len(data) > int(config().get("MAX_UPLOAD_BYTES", "104857600")):
        raise ValueError("Book exceeds upload limit")
    if payload["action"] == "inspect":
        result = inspect(data, payload["format"], payload["hash"])
        transfer(payload["coverUpload"], result.pop("cover"), "image/png")
        return result
    with open_book(data, payload["format"]) as doc:
        if payload["action"] == "range":
            start = int(payload["start"])
            end = min(int(payload["end"]), start + 20)
            sections = extract(doc, start, end)
            encoded = json.dumps(sections).encode()
            if len(encoded) > 40 * 1024 * 1024:
                raise ValueError(
                    "Extracted section exceeds 40 MiB; reduce source image sizes"
                )
            transfer(payload["upload"], encoded, "application/json")
            return {"count": len(sections)}
        if payload["action"] == "convert":
            if doc.page_count > 1000:
                raise ValueError("MOBI conversion is limited to 1000 extracted pages")
            sections = extract(doc, 0, doc.page_count)
            transfer(
                payload["upload"],
                make_epub(sections, payload["title"], payload["author"]),
                "application/epub+zip",
            )
            return {"converted": True}
    raise ValueError("Unknown extraction operation")


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size < 100000:
                raise ValueError("Invalid request size")
            body = self.rfile.read(size)
            timestamp = self.headers.get("X-AJ-Time", "0")
            secret = config().get("EXTRACTOR_SECRET", "")
            expected = hmac.new(
                secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256
            ).hexdigest()
            if (
                len(secret) < 32
                or abs(time.time() - int(timestamp)) > 300
                or not hmac.compare_digest(
                    expected, self.headers.get("X-AJ-Signature", "")
                )
            ):
                self.send_response(401)
                self.end_headers()
                return
            result = execute(json.loads(body))
            self.send_response(200)
        except ValueError as e:
            result = {"error": str(e)}
            self.send_response(422)
        except Exception:
            result = {
                "error": "Book processing failed. The file may be malformed, protected, or unsupported."
            }
            self.send_response(422)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
