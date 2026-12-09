"""Persist extraction atomically; R2 is reserved for books and covers."""

import json


class LeaseLost(Exception):
    pass


def check_lease(cur, book_id, token):
    cur.execute(
        'SELECT id FROM books WHERE id=%s AND "processingLease"=%s '
        "AND \"processingLeaseUntil\">now() AND status IN ('queued','extracting','converting') FOR UPDATE",
        (book_id, token),
    )
    if not cur.fetchone():
        raise LeaseLost("Import stopped or lease expired")


def save_range(
    database_url, book_id, start, end, sections, connection=None, token=None
):
    import psycopg
    from contextlib import nullcontext

    size = len(json.dumps(sections).encode())
    if size > 40 * 1024 * 1024:
        raise ValueError("Extracted section exceeds 40 MiB; reduce source image sizes")
    manager = (
        nullcontext(connection)
        if connection is not None
        else psycopg.connect(database_url, connect_timeout=15, prepare_threshold=None)
    )
    with manager as conn, conn.transaction(), conn.cursor() as cur:
        if token:
            check_lease(cur, book_id, token)
        else:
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
        section_rows = [
            (
                book_id,
                s["id"],
                s["chapter"],
                s["page"],
                i,
                start,
                s["width"],
                s["height"],
                s["warnings"],
            )
            for i, s in enumerate(sections)
        ]
        paragraph_rows = [
            (book_id, s["id"], i, p["id"], p["text"], p.get("bbox"), p.get("image"))
            for s in sections
            for i, p in enumerate(s["paragraphs"])
        ]
        # COPY streams rows without a network round trip for each page.
        with cur.copy(
            'COPY source_sections ("bookId",id,chapter,page,ordinal,"rangeStart",width,height,warnings) FROM STDIN'
        ) as copy:
            for row in section_rows:
                copy.write_row(row)
        with cur.copy(
            'COPY source_paragraphs ("bookId","sectionId",ordinal,id,text,bbox,image) FROM STDIN'
        ) as copy:
            for row in paragraph_rows:
                copy.write_row(row)
        cur.execute(
            'INSERT INTO extraction_batches ("bookId",start,"end",bytes) VALUES (%s,%s,%s,%s) '
            'ON CONFLICT ("bookId",start) DO UPDATE SET "end"=excluded."end",bytes=excluded.bytes',
            (book_id, start, end, size),
        )
        cur.execute(
            'UPDATE books SET "extractedPages"=greatest("extractedPages",%s) WHERE id=%s',
            (end, book_id),
        )


def saved_sections(conn, book_id):
    from psycopg.rows import dict_row

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "SELECT id,chapter,page,width,height,warnings FROM source_sections "
            'WHERE "bookId"=%s ORDER BY "rangeStart",ordinal',
            (book_id,),
        )
        sections = cur.fetchall()
        by_id = {s["id"]: s for s in sections}
        for section in sections:
            section["paragraphs"] = []
        cur.execute(
            'SELECT "sectionId",id,text,bbox,image FROM source_paragraphs '
            'WHERE "bookId"=%s ORDER BY ordinal',
            (book_id,),
        )
        for paragraph in cur:
            section_id = paragraph.pop("sectionId")
            by_id[section_id]["paragraphs"].append(paragraph)
        return sections
