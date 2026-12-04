"""Persist extraction atomically; R2 is reserved for books and covers."""

import json


def save_range(database_url, book_id, start, end, sections):
    import psycopg

    size = len(json.dumps(sections).encode())
    if size > 40 * 1024 * 1024:
        raise ValueError("Extracted section exceeds 40 MiB; reduce source image sizes")
    with psycopg.connect(
        database_url, connect_timeout=15, prepare_threshold=None
    ) as conn:
        with conn.cursor() as cur:
            # Serialize retries and the combined artifact-size check for this book.
            cur.execute("SELECT id FROM books WHERE id=%s FOR UPDATE", (book_id,))
            if not cur.fetchone():
                raise ValueError("Book unavailable")
            cur.execute(
                'SELECT "end" FROM extraction_batches WHERE "bookId"=%s AND start=%s',
                (book_id, start),
            )
            existing = cur.fetchone()
            if existing and existing[0] >= end:
                return
            cur.execute(
                'SELECT coalesce(sum(bytes),0) FROM extraction_batches WHERE "bookId"=%s AND start<>%s',
                (book_id, start),
            )
            if cur.fetchone()[0] + size > 104857600:
                raise ValueError("Extracted book exceeds 100 MiB; reduce image sizes")
            cur.execute(
                'DELETE FROM source_sections WHERE "bookId"=%s AND "rangeStart"=%s',
                (book_id, start),
            )
            for ordinal, section in enumerate(sections):
                cur.execute(
                    'INSERT INTO source_sections ("bookId",id,chapter,page,ordinal,"rangeStart",width,height,warnings) '
                    "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (
                        book_id,
                        section["id"],
                        section["chapter"],
                        section["page"],
                        ordinal,
                        start,
                        section["width"],
                        section["height"],
                        section["warnings"],
                    ),
                )
                cur.executemany(
                    'INSERT INTO source_paragraphs ("bookId","sectionId",ordinal,id,text,bbox,image) '
                    "VALUES (%s,%s,%s,%s,%s,%s,%s)",
                    [
                        (
                            book_id,
                            section["id"],
                            i,
                            p["id"],
                            p["text"],
                            p.get("bbox"),
                            p.get("image"),
                        )
                        for i, p in enumerate(section["paragraphs"])
                    ],
                )
            cur.execute(
                'INSERT INTO extraction_batches ("bookId",start,"end",bytes) VALUES (%s,%s,%s,%s) '
                'ON CONFLICT ("bookId",start) DO UPDATE SET "end"=excluded."end",bytes=excluded.bytes',
                (book_id, start, end, size),
            )
            cur.execute(
                'UPDATE books SET "extractedPages"=greatest("extractedPages",%s) WHERE id=%s',
                (end, book_id),
            )
