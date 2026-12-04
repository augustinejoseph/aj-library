import unittest
import io
import zipfile
import hashlib
import struct
import pymupdf
from extractor.core import inspect, open_book, extract, make_epub, validate_bytes


class ExtractTests(unittest.TestCase):
    def pdf(self):
        doc = pymupdf.open()
        for text in [
            "A chapter about learning. Supporting arguments and examples.",
            "Another chapter and a useful caveat.",
        ]:
            page = doc.new_page()
            page.insert_text((72, 72), text)
        doc.set_metadata({"title": "Learning", "author": "Test author"})
        doc.set_toc([[1, "Learning", 1], [1, "Practice", 2]])
        return doc.tobytes()

    def test_metadata_and_stable_locations(self):
        data = self.pdf()
        meta = inspect(data, "pdf", hashlib.sha256(data).hexdigest())
        self.assertEqual(meta["title"], "Learning")
        self.assertEqual(meta["pageCount"], 2)
        with open_book(data, "pdf") as doc:
            first = extract(doc, 0, 1)
            second = extract(doc, 0, 1)
            self.assertEqual(first, second)
            self.assertEqual(first[0]["chapter"], "Learning")
            self.assertTrue(first[0]["paragraphs"][0]["bbox"])

    def test_encrypted_pdf_rejected(self):
        with pymupdf.open(stream=self.pdf(), filetype="pdf") as doc:
            data = doc.tobytes(
                encryption=pymupdf.PDF_ENCRYPT_AES_256,
                owner_pw="owner",
                user_pw="secret",
            )
        with self.assertRaisesRegex(ValueError, "Encrypted"):
            open_book(data, "pdf")

    def test_bad_file_and_hash_rejected(self):
        with self.assertRaises(ValueError):
            open_book(b"garbage", "pdf")
        with self.assertRaisesRegex(ValueError, "hash"):
            inspect(self.pdf(), "pdf", "bad")

    def test_scanned_page_is_flagged(self):
        doc = pymupdf.open()
        doc.new_page()
        sections = extract(doc, 0, 1)
        self.assertTrue(any("OCR" in s for s in sections[0]["warnings"]))

    def test_epub_roundtrip_sanitizes_publisher_markup(self):
        sections = [
            {
                "id": "p1",
                "chapter": "Chapter",
                "paragraphs": [
                    {"id": "p1-b1", "text": "<script>alert(1)</script> useful text"}
                ],
            }
        ]
        data = make_epub(sections, "Book", "Author")
        validate_bytes(data, "epub")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            html = z.read("s0.xhtml").decode()
            self.assertNotIn("<script>", html)
            self.assertIn("&lt;script&gt;", html)
        with open_book(data, "epub") as doc:
            self.assertIn("useful text", str(extract(doc, 0, 20)))

    def test_drm_epub_rejected(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as z:
            z.writestr("mimetype", "application/epub+zip")
            z.writestr(
                "META-INF/encryption.xml",
                '<encryption xmlns:e="http://www.w3.org/2001/04/xmlenc#"><e:EncryptionMethod Algorithm="drm"/></encryption>',
            )
        with self.assertRaisesRegex(ValueError, "DRM"):
            validate_bytes(data.getvalue(), "epub")

    def test_missing_metadata_fallback(self):
        d = pymupdf.open()
        d.new_page().insert_text((72, 72), "Usable text")
        data = d.tobytes()
        self.assertEqual(
            inspect(data, "pdf", hashlib.sha256(data).hexdigest())["title"], ""
        )

    def test_partial_extraction_retains_gap(self):
        d = pymupdf.open()
        d.new_page().insert_text((72, 72), "Usable text")
        d.new_page()
        sections = extract(d, 0, 2)
        self.assertTrue(sections[0]["paragraphs"])
        self.assertTrue(sections[1]["warnings"])

    def test_mobi_to_reader_epub(self):
        text = b"<html><head><title>Learning</title></head><body><h1>Learning</h1><p>A useful idea with arguments, examples, and caveats.</p></body></html>"
        header = bytearray(232)
        header[:4] = b"MOBI"
        for offset, value in [
            (4, 232),
            (8, 2),
            (12, 65001),
            (16, 123),
            (20, 6),
            (64, 2),
            (68, 248),
            (72, 8),
            (76, 9),
            (88, 6),
            (92, 0xFFFFFFFF),
        ]:
            struct.pack_into(">I", header, offset, value)
        record = (
            struct.pack(">HHIHHHH", 1, 0, len(text), 1, 4096, 0, 0)
            + header
            + b"Learning"
        )
        pdb = bytearray(78)
        pdb[:8] = b"Learning"
        pdb[60:68] = b"BOOKMOBI"
        struct.pack_into(">H", pdb, 76, 2)
        data = (
            bytes(pdb)
            + struct.pack(">I4sI4s", 94, b"\0\0\0\0", 94 + len(record), b"\0\0\0\1")
            + record
            + text
        )
        with open_book(data, "mobi") as doc:
            sections = extract(doc, 0, doc.page_count)
        self.assertIn("useful idea", str(sections))
        epub = make_epub(sections, "Learning", "Author")
        with open_book(epub, "epub") as doc:
            self.assertIn("useful idea", str(extract(doc, 0, doc.page_count)))


if __name__ == "__main__":
    unittest.main()
