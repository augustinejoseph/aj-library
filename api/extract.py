from http.server import BaseHTTPRequestHandler
import hashlib
import hmac
import json
import os
import re
import time
import sys
import urllib.request
from extractor.core import inspect, inspect_document, open_book, extract, make_epub
from extractor.database import save_range, saved_sections, check_lease, LeaseLost


# Node tooling and the deployed Python function use the same APP_CONFIG contract.
def config():
    raw = os.environ.get("APP_CONFIG")
    values = {}
    if raw is not None:
        raw = re.sub(r"^(?:export\s+)?APP_CONFIG\s*=\s*", "", raw.strip())
        if len(raw) > 1 and raw[0] == raw[-1] and raw[0] in ("'", "`"):
            raw = raw[1:-1]
        try:
            values = json.loads(raw)
            if isinstance(values, str):
                values = json.loads(values)
        except (ValueError, TypeError):
            raise ValueError(
                "APP_CONFIG must contain valid JSON; configuration contents are hidden"
            ) from None
        if not isinstance(values, dict) or any(
            not re.fullmatch(r"[A-Z][A-Z0-9_]*", key)
            or key == "APP_CONFIG"
            or not isinstance(value, str)
            for key, value in values.items()
        ):
            raise ValueError("APP_CONFIG requires uppercase keys and string values")
    # Match AJ Health: explicit runtime variables override the JSON bundle.
    return {**values, **os.environ}


def transfer(url, body=None, mime=None):
    request = urllib.request.Request(
        url,
        data=body,
        method="PUT" if body is not None else "GET",
        headers={"Content-Type": mime} if mime else {},
    )
    with urllib.request.urlopen(request, timeout=240) as response:
        return response.read(104857601) if body is None else None


def process_import(payload):
    import psycopg
    from psycopg.types.json import Jsonb

    started = time.monotonic()
    # Leave time for a slow final checkpoint and the caller's finalization.
    deadline = started + min(150, max(1, float(payload.get("budget", 150))))
    book_id, token = payload["bookId"], payload["lease"]
    timings = {"event": "book_import", "bookId": book_id, "batches": 0}
    try:
        with psycopg.connect(
            config()["DATABASE_URL"],
            connect_timeout=15,
            prepare_threshold=None,
            autocommit=True,
        ) as conn:

            def renew():
                with conn.transaction(), conn.cursor() as cur:
                    check_lease(cur, book_id, token)
                    cur.execute(
                        'UPDATE books SET "processingLeaseUntil"=now()+make_interval(secs=>330) WHERE id=%s',
                        (book_id,),
                    )

            renew()
            timings["connectMs"] = round((time.monotonic() - started) * 1000)
            stage = time.monotonic()
            data = transfer(payload["download"])
            timings["downloadMs"] = round((time.monotonic() - stage) * 1000)
            timings["downloadBytes"] = len(data)
            if len(data) > int(config().get("MAX_UPLOAD_BYTES", "104857600")):
                raise ValueError("Book exceeds upload limit")
            if hashlib.sha256(data).hexdigest() != payload["hash"]:
                raise ValueError("Uploaded file hash does not match; upload it again")
            opened = time.monotonic()
            with open_book(data, payload["format"]) as doc:
                timings["openMs"] = round((time.monotonic() - opened) * 1000)
                if payload["inspect"]:
                    stage = time.monotonic()
                    metadata = inspect_document(doc)
                    transfer(payload["coverUpload"], metadata.pop("cover"), "image/png")
                    with conn.transaction(), conn.cursor() as cur:
                        check_lease(cur, book_id, token)
                        cur.execute(
                            'UPDATE books SET "pageCount"=%s,metadata=%s,'
                            "title=coalesce(%s,title),"
                            "author=coalesce(%s,author),status=%s,error=NULL WHERE id=%s",
                            (
                                metadata["pageCount"],
                                Jsonb(metadata),
                                metadata["title"] or None,
                                metadata["author"] or None,
                                "extracting",
                                book_id,
                            ),
                        )
                    timings["inspectMs"] = round((time.monotonic() - stage) * 1000)
                start = int(payload["start"])
                image_cache = {}
                timings["extractMs"], timings["writeMs"] = 0, 0
                estimated_batch = 0
                while (
                    start < doc.page_count
                    and time.monotonic() + estimated_batch < deadline
                ):
                    batch_started = time.monotonic()
                    renew()
                    end = min(start + 20, doc.page_count)
                    stage = time.monotonic()
                    sections = extract(doc, start, end, image_cache)
                    timings["extractMs"] += round((time.monotonic() - stage) * 1000)
                    stage = time.monotonic()
                    save_range(None, book_id, start, end, sections, conn, token)
                    timings["writeMs"] += round((time.monotonic() - stage) * 1000)
                    timings["batches"] += 1
                    estimated_batch = max(1, (time.monotonic() - batch_started) * 1.25)
                    start = end
                return {"complete": start >= doc.page_count, "extractedPages": start}
    except LeaseLost:
        return {"stopped": True}
    finally:
        if sys.platform != "win32":
            import resource

            timings["processPeakRssBytes"] = resource.getrusage(
                resource.RUSAGE_SELF
            ).ru_maxrss * (1 if sys.platform == "darwin" else 1024)
        timings["totalMs"] = round((time.monotonic() - started) * 1000)
        print(json.dumps(timings), file=sys.stderr, flush=True)


def convert_saved(payload):
    import psycopg

    with psycopg.connect(config()["DATABASE_URL"], autocommit=True) as conn:
        with conn.transaction(), conn.cursor() as cur:
            check_lease(cur, payload["bookId"], payload["lease"])
        sections = saved_sections(conn, payload["bookId"])
        if len(sections) > 1000:
            raise ValueError("MOBI conversion is limited to 1000 extracted pages")
        content = make_epub(sections, payload["title"], payload["author"])
        with conn.transaction(), conn.cursor() as cur:
            check_lease(cur, payload["bookId"], payload["lease"])
        transfer(payload["upload"], content, "application/epub+zip")
        return {"converted": True}


def execute(payload):
    if payload["action"] == "process":
        return process_import(payload)
    if payload["action"] == "convert_saved":
        return convert_saved(payload)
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
            save_range(
                config()["DATABASE_URL"], payload["bookId"], start, end, sections
            )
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
            secret = config().get("AUTH_SECRET", "")
            expected = hmac.new(
                secret.encode(),
                b"aj-library-extractor:" + timestamp.encode() + b"." + body,
                hashlib.sha256,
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
            result = {"error": "Book processing was interrupted. It will be retried."}
            self.send_response(503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
