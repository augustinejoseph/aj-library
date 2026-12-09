"""Compare repeated-download extraction with document reuse on an isolated DB.

Run: AJ_LIBRARY_TEST_DB=postgres://...@127.0.0.1:55438/... \
     .venv/bin/python -m scripts.benchmark_import [book.pdf book.epub book.mobi]
Storage is mocked in memory: timings exclude real network latency.
"""

import hashlib
import json
import os
import time
import uuid
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlparse
import sys
import psycopg
import pymupdf
from api.extract import execute
from extractor.core import make_epub


def fixtures():
    for name, pages, illustrated in [
        ("small.pdf", 20, False),
        ("large.pdf", 400, False),
        ("illustrated.pdf", 60, True),
    ]:
        with pymupdf.open() as doc:
            image = pymupdf.Pixmap(pymupdf.csRGB, (0, 0, 1200, 800), False)
            image.clear_with(180)
            for n in range(pages):
                page = doc.new_page()
                page.insert_text(
                    (72, 72),
                    f"A searchable passage about learning and practice. Page {n + 1}.",
                )
                if illustrated:
                    page.insert_image(
                        pymupdf.Rect(72, 100, 500, 400), stream=image.tobytes("png")
                    )
            yield name, doc.tobytes()
    yield "flowing.epub", make_epub(
        [
            {
                "chapter": f"Chapter {n}",
                "paragraphs": [
                    {"id": f"p{n}", "text": "A useful passage about learning. " * 100}
                ],
            }
            for n in range(20)
        ],
        "Benchmark",
        "Test",
    )


def run(url, name, data, mode):
    book_id, lease = str(uuid.uuid4()), str(uuid.uuid4())
    owner = f"benchmark-{book_id}"
    kind = Path(name).suffix[1:].lower()
    digest = hashlib.sha256(data).hexdigest()
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("INSERT INTO users (id,email) VALUES (%s,%s)", (owner, owner))
        conn.execute(
            'INSERT INTO books (id,owner,hash,title,format,size,key,status,"processingLease","processingLeaseUntil") '
            "VALUES (%s,%s,%s,'Benchmark',%s,%s,'test','queued',%s,now()+interval '330 seconds')",
            (book_id, owner, digest, kind, len(data), lease),
        )
        downloads = 0

        def transfer(_url, body=None, mime=None):
            nonlocal downloads
            if body is None:
                downloads += 1
                return data

        started = time.perf_counter()
        try:
            payload = {
                "download": "memory-book",
                "format": kind,
                "hash": digest,
                "coverUpload": "memory-cover",
                "bookId": book_id,
            }
            with (
                patch("api.extract.config", return_value={"DATABASE_URL": url}),
                patch("api.extract.transfer", side_effect=transfer),
            ):
                if mode == "repeated_downloads":
                    meta = execute({**payload, "action": "inspect"})
                    for start in range(0, meta["pageCount"], 20):
                        execute(
                            {
                                **payload,
                                "action": "range",
                                "start": start,
                                "end": min(start + 20, meta["pageCount"]),
                            }
                        )
                else:
                    result = execute(
                        {
                            **payload,
                            "action": "process",
                            "start": 0,
                            "inspect": True,
                            "lease": lease,
                        }
                    )
                    assert result["complete"], "Fixture exceeded one worker budget"
            elapsed = round((time.perf_counter() - started) * 1000)
            rows = conn.execute(
                'SELECT id,text,bbox,image FROM source_paragraphs WHERE "bookId"=%s ORDER BY "sectionId",ordinal',
                (book_id,),
            ).fetchall()
            print(
                json.dumps(
                    {
                        "fixture": name,
                        "mode": mode,
                        "milliseconds": elapsed,
                        "downloads": downloads,
                        "downloadBytes": downloads * len(data),
                        "paragraphs": len(rows),
                    }
                )
            )
            return rows
        finally:
            conn.execute("DELETE FROM books WHERE id=%s", (book_id,))
            conn.execute("DELETE FROM users WHERE id=%s", (owner,))


def main():
    url = os.environ.get("AJ_LIBRARY_TEST_DB", "")
    parsed = urlparse(url)
    if parsed.hostname != "127.0.0.1" or parsed.port != 55438:
        raise SystemExit(
            "Requires an isolated migrated AJ_LIBRARY_TEST_DB at 127.0.0.1:55438"
        )
    books = (
        [(Path(path).name, Path(path).read_bytes()) for path in sys.argv[1:]]
        if sys.argv[1:]
        else fixtures()
    )
    for name, data in books:
        before = run(url, name, data, "repeated_downloads")
        after = run(url, name, data, "reused_document")
        assert before == after, f"Extracted content changed: {name}"


if __name__ == "__main__":
    main()
