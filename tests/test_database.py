import os
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlparse

import psycopg
import pymupdf
from extractor.database import save_range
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
