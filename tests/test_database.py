import os
import hashlib
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlparse

import psycopg
import pymupdf
from extractor.database import save_range, LeaseLost
from api.extract import execute

URL = os.environ.get("AJ_LIBRARY_TEST_DB", "")
LOCAL = bool(
    URL and urlparse(URL).hostname == "127.0.0.1" and urlparse(URL).port == 55438
)


@unittest.skipUnless(LOCAL, "Requires isolated local AJ_LIBRARY_TEST_DB")
class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.book = str(uuid.uuid4())
        self.owner = "extract-" + self.book
        with psycopg.connect(URL) as conn:
            conn.execute(
                "INSERT INTO users (id,email) VALUES (%s,%s)", (self.owner, self.owner)
            )
            conn.execute(
                "INSERT INTO books (id,owner,hash,title,format,size,key) VALUES (%s,%s,%s,%s,%s,%s,%s)",
                (self.book, self.owner, self.book, "Test", "pdf", 1, "test"),
            )

    def tearDown(self):
        with psycopg.connect(URL) as conn:
            conn.execute("DELETE FROM books WHERE id=%s", (self.book,))
            conn.execute("DELETE FROM users WHERE id=%s", (self.owner,))

    def test_range_writes_text_to_database_and_reuses_completed_batch(self):
        doc = pymupdf.open()
        doc.new_page().insert_text((72, 72), "Searchable passage about memory.")
        data = doc.tobytes()
        with (
            patch("api.extract.transfer", return_value=data) as transfer,
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            result = execute(
                {
                    "action": "range",
                    "bookId": self.book,
                    "download": "signed-book",
                    "format": "pdf",
                    "start": 0,
                    "end": 1,
                }
            )
        self.assertEqual(result["count"], 1)
        # Only the original is downloaded. No JSON is uploaded to object storage.
        transfer.assert_called_once_with("signed-book")
        with psycopg.connect(URL) as conn:
            row = conn.execute(
                'SELECT text FROM source_paragraphs WHERE "bookId"=%s', (self.book,)
            ).fetchone()
            self.assertIn("memory", row[0])
            found = conn.execute(
                "SELECT count(*) FROM source_paragraphs WHERE to_tsvector('simple',text) @@ plainto_tsquery('simple','memory') AND \"bookId\"=%s",
                (self.book,),
            ).fetchone()[0]
            self.assertEqual(found, 1)
        save_range(URL, self.book, 0, 1, [])
        with psycopg.connect(URL) as conn:
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM source_paragraphs WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                1,
            )
            self.assertEqual(
                conn.execute(
                    'SELECT "extractedPages" FROM books WHERE id=%s', (self.book,)
                ).fetchone()[0],
                1,
            )

    def test_failed_batch_rolls_back_sections_and_progress(self):
        section = {
            "id": "same",
            "chapter": "One",
            "page": 1,
            "width": 100,
            "height": 100,
            "warnings": [],
            "paragraphs": [],
        }
        with self.assertRaises(psycopg.errors.UniqueViolation):
            save_range(URL, self.book, 0, 2, [section, section])
        with psycopg.connect(URL) as conn:
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM source_sections WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                0,
            )
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM extraction_batches WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                0,
            )
            self.assertEqual(
                conn.execute(
                    'SELECT "extractedPages" FROM books WHERE id=%s', (self.book,)
                ).fetchone()[0],
                0,
            )

    def import_payload(self, pages=45):
        doc = pymupdf.open()
        for n in range(pages):
            doc.new_page().insert_text((72, 72), f"Useful searchable passage {n}.")
        data = doc.tobytes()
        token = str(uuid.uuid4())
        with psycopg.connect(URL) as conn:
            conn.execute(
                "UPDATE books SET status='queued', \"processingLease\"=%s, "
                "\"processingLeaseUntil\"=now()+interval '330 seconds' WHERE id=%s",
                (token, self.book),
            )
        return data, {
            "action": "process",
            "bookId": self.book,
            "lease": token,
            "download": "signed-book",
            "coverUpload": "signed-cover",
            "format": "pdf",
            "hash": hashlib.sha256(data).hexdigest(),
            "start": 0,
            "inspect": True,
        }

    def test_multi_batch_import_downloads_and_opens_once(self):
        from extractor.core import open_book

        data, payload = self.import_payload()
        with (
            patch("api.extract.transfer", return_value=data) as transfer,
            patch("api.extract.open_book", wraps=open_book) as opened,
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            self.assertEqual(execute(payload), {"complete": True, "extractedPages": 45})
        opened.assert_called_once()
        self.assertEqual(
            [call.args[0] for call in transfer.call_args_list],
            ["signed-book", "signed-cover"],
        )
        with psycopg.connect(URL) as conn:
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM source_sections WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                45,
            )
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM extraction_batches WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                3,
            )

    def test_worker_failure_resumes_committed_checkpoint(self):
        data, payload = self.import_payload()

        def interrupted(*args):
            if args[2] == 20:
                raise ConnectionError("Interrupted after first commit")
            return save_range(*args)

        with (
            patch("api.extract.transfer", return_value=data),
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            with patch("api.extract.save_range", side_effect=interrupted):
                with self.assertRaises(ConnectionError):
                    execute(payload)
            with psycopg.connect(URL) as conn:
                self.assertEqual(
                    conn.execute(
                        'SELECT "extractedPages" FROM books WHERE id=%s', (self.book,)
                    ).fetchone()[0],
                    20,
                )
            payload.update(start=20, inspect=False)
            self.assertTrue(execute(payload)["complete"])
            # Duplicate checkpoint writes preserve existing data.
            payload.update(start=0)
            self.assertTrue(execute(payload)["complete"])
        with psycopg.connect(URL) as conn:
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM source_sections WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                45,
            )

    def test_cancelled_or_expired_worker_cannot_save(self):
        data, payload = self.import_payload(1)
        with psycopg.connect(URL) as conn:
            conn.execute(
                "UPDATE books SET status='cancelled' WHERE id=%s", (self.book,)
            )
        with (
            patch("api.extract.transfer") as transfer,
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            self.assertEqual(execute(payload), {"stopped": True})
            transfer.assert_not_called()
        with psycopg.connect(URL) as conn:
            conn.execute(
                "UPDATE books SET status='queued', \"processingLeaseUntil\"=now()-interval '1 second' WHERE id=%s",
                (self.book,),
            )
        with self.assertRaises(LeaseLost):
            save_range(URL, self.book, 0, 1, [], token=payload["lease"])

    def test_deadline_returns_checkpoint_for_continuation(self):
        data, payload = self.import_payload()
        clock = [0]

        def checkpoint(*args):
            save_range(*args)
            clock[0] = 2

        with (
            patch("api.extract.transfer", return_value=data),
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
            patch("api.extract.time.monotonic", side_effect=lambda: clock[0]),
            patch("api.extract.save_range", side_effect=checkpoint),
        ):
            self.assertEqual(
                execute({**payload, "budget": 1}),
                {"complete": False, "extractedPages": 20},
            )

    def test_cancellation_during_extraction_rolls_back_uncommitted_batch(self):
        from extractor.core import extract

        data, payload = self.import_payload()

        def cancelled(doc, start, end, cache):
            sections = extract(doc, start, end, cache)
            with psycopg.connect(URL) as conn:
                conn.execute(
                    "UPDATE books SET status='cancelled' WHERE id=%s", (self.book,)
                )
            return sections

        with (
            patch("api.extract.transfer", return_value=data),
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
            patch("api.extract.extract", side_effect=cancelled),
        ):
            self.assertEqual(execute(payload), {"stopped": True})
        with psycopg.connect(URL) as conn:
            self.assertEqual(
                conn.execute(
                    'SELECT count(*) FROM source_sections WHERE "bookId"=%s',
                    (self.book,),
                ).fetchone()[0],
                0,
            )

    def test_mobi_conversion_reuses_saved_sections_without_downloading_original(self):
        data, payload = self.import_payload(1)
        with (
            patch("api.extract.transfer", return_value=data),
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            execute(payload)
        with (
            patch("api.extract.transfer") as transfer,
            patch("api.extract.config", return_value={"DATABASE_URL": URL}),
        ):
            execute(
                {
                    "action": "convert_saved",
                    "bookId": self.book,
                    "lease": payload["lease"],
                    "title": "Book",
                    "author": "Author",
                    "upload": "converted-epub",
                }
            )
        transfer.assert_called_once()
        self.assertEqual(transfer.call_args.args[0], "converted-epub")
        self.assertIn(b"PK", transfer.call_args.args[1][:4])

    def test_existing_json_results_survive_schema_migration(self):
        name = "library_migration_" + uuid.uuid4().hex
        from psycopg import sql
        from psycopg.types.json import Jsonb

        with psycopg.connect(URL, autocommit=True) as admin:
            admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
            try:
                with psycopg.connect(URL, dbname=name) as conn:
                    root = Path(__file__).resolve().parents[1] / "drizzle"
                    for path in sorted(root.glob("000[012]_*.sql")):
                        conn.execute(path.read_text())
                    conn.execute("INSERT INTO users (id,email) VALUES ('test','test')")
                    conn.execute(
                        "INSERT INTO books (id,owner,hash,title,format,size,key) VALUES (%s,'test','hash','Title','pdf',1,'key')",
                        (self.book,),
                    )
                    run = str(uuid.uuid4())
                    conn.execute(
                        "INSERT INTO runs (id,\"bookId\",model,\"sourceVersion\",\"promptVersion\",pricing,estimate,total) VALUES (%s,%s,'test','v1','v1','{}','{}',1)",
                        (run, self.book),
                    )
                    card = {
                        "id": "card-1",
                        "title": "Memory",
                        "idea": "Practice helps.",
                        "arguments": ['A "quote"'],
                        "examples": ["漢字"],
                        "caveats": [],
                        "sources": ["p1-b0"],
                    }
                    conn.execute(
                        'INSERT INTO results ("runId",part,data) VALUES (%s,0,%s)',
                        (
                            run,
                            Jsonb(
                                {
                                    "sectionId": "p1",
                                    "cards": [card],
                                    "categories": ["Learning"],
                                    "gaps": [],
                                }
                            ),
                        ),
                    )
                    conn.execute(
                        "INSERT INTO source_sections (\"bookId\",id,chapter,page,locations,warnings) VALUES (%s,'p1','One',1,'[]',%s)",
                        (self.book, Jsonb(['A "quote"', "漢字"])),
                    )
                    for path in sorted(root.glob("000[34]_*.sql")):
                        conn.execute(path.read_text())
                    row = conn.execute(
                        'SELECT title,idea,arguments,examples FROM result_cards WHERE "runId"=%s',
                        (run,),
                    ).fetchone()
                    self.assertEqual(
                        row,
                        (
                            card["title"],
                            card["idea"],
                            card["arguments"],
                            card["examples"],
                        ),
                    )
                    self.assertEqual(
                        conn.execute(
                            'SELECT warnings FROM source_sections WHERE "bookId"=%s',
                            (self.book,),
                        ).fetchone()[0],
                        ['A "quote"', "漢字"],
                    )
            finally:
                admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))
