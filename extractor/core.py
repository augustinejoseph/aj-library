"""Bounded book inspection and extraction. Never executes publisher HTML or scripts."""

import base64
import hashlib
import html
import io
import json
import zipfile
import xml.etree.ElementTree as ET
import pymupdf

MAX_PAGES = 5000
MAX_EXPANDED = 512 * 1024 * 1024


def validate_bytes(data, kind):
    if kind == "pdf" and not data[:1024].lstrip().startswith(b"%PDF-"):
        raise ValueError("File content is not a PDF")
    if kind == "mobi" and (
        len(data) < 78 or data[60:68] not in (b"BOOKMOBI", b"TEXtREAd")
    ):
        raise ValueError("File content is not a supported MOBI book")
    if kind == "epub":
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(f.file_size for f in archive.infolist()) > MAX_EXPANDED:
                raise ValueError("Expanded EPUB exceeds 512 MiB")
            if archive.read("mimetype").strip() != b"application/epub+zip":
                raise ValueError("File content is not an EPUB")
            if "META-INF/encryption.xml" in archive.namelist():
                root = ET.fromstring(archive.read("META-INF/encryption.xml"))
                methods = root.findall(
                    ".//{http://www.w3.org/2001/04/xmlenc#}EncryptionMethod"
                )
                if any(
                    m.get("Algorithm")
                    not in (
                        "http://www.idpf.org/2008/embedding",
                        "http://ns.adobe.com/pdf/enc#RC",
                    )
                    for m in methods
                ):
                    raise ValueError("DRM-protected EPUBs are not supported")


def open_book(data, kind):
    try:
        validate_bytes(data, kind)
        doc = pymupdf.open(stream=data, filetype=kind)
    except (
        pymupdf.FileDataError,
        zipfile.BadZipFile,
        KeyError,
        ET.ParseError,
    ) as error:
        raise ValueError("Book is malformed or unsupported") from error
    if doc.needs_pass:
        doc.close()
        raise ValueError("Encrypted books are not supported")
    if not 0 < doc.page_count <= MAX_PAGES:
        doc.close()
        raise ValueError(f"Books must have 1–{MAX_PAGES} extracted pages")
    return doc


def image_uri(image):
    pix = pymupdf.Pixmap(image)
    if pix.width > 1400 or pix.height > 1400:
        scale = min(1400 / pix.width, 1400 / pix.height)
        pix = pymupdf.Pixmap(
            pix, max(1, int(pix.width * scale)), max(1, int(pix.height * scale)), None
        )
    if pix.colorspace and pix.colorspace.n > 3:
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    return "data:image/png;base64," + base64.b64encode(pix.tobytes("png")).decode()


def extract(doc, start, end, image_cache=None):
    sections = []
    toc = [row for row in doc.get_toc() if row[2] > 0]
    for n in range(start, min(end, doc.page_count)):
        page = doc[n]
        chapter = next(
            (str(row[1]) for row in reversed(toc) if row[2] <= n + 1),
            f"Section {n//20+1}",
        )
        paragraphs = []
        warnings = []
        data = page.get_text("dict", sort=True)
        for i, block in enumerate(data["blocks"]):
            item = {"id": f"p{n+1}-b{i}", "text": "", "bbox": list(block["bbox"])}
            if block["type"] == 0:
                item["text"] = "\n".join(
                    "".join(s["text"] for s in line["spans"]) for line in block["lines"]
                ).strip()
            elif block["type"] == 1:
                if len(block["image"]) <= 5 * 1024 * 1024:
                    try:
                        key = hashlib.sha256(block["image"]).digest()
                        cached = (
                            image_cache.get(key) if image_cache is not None else None
                        )
                        item["image"] = cached or image_uri(block["image"])
                        if (
                            image_cache is not None
                            and len(item["image"]) <= 1024 * 1024
                        ):
                            if len(image_cache) >= 8:
                                image_cache.pop(next(iter(image_cache)))
                            image_cache[key] = item["image"]
                    except Exception:
                        warnings.append(
                            "An illustration could not be extracted; inspect the original."
                        )
                else:
                    warnings.append(
                        "A large illustration requires inspection in the original."
                    )
                warnings.append(
                    "Illustration: inspect the original; AI does not analyze images."
                )
            if item["text"] or item.get("image"):
                paragraphs.append(item)
        if not any(p["text"] for p in paragraphs):
            warnings.append("No selectable text on this page; OCR is not enabled.")
        if doc.is_pdf and page.get_drawings():
            warnings.append(
                "Vector graphics or tables may require inspection in the original PDF."
            )
        sections.append(
            {
                "id": f"p{n+1}",
                "page": n + 1,
                "chapter": chapter,
                "width": page.rect.width,
                "height": page.rect.height,
                "paragraphs": paragraphs,
                "warnings": list(dict.fromkeys(warnings)),
            }
        )
    return sections


def inspect(data, kind, expected_hash):
    if hashlib.sha256(data).hexdigest() != expected_hash:
        raise ValueError("Uploaded file hash does not match; upload it again")
    with open_book(data, kind) as doc:
        return inspect_document(doc)


def inspect_document(doc):
    meta = doc.metadata or {}
    cover = (
        doc[0]
        .get_pixmap(
            matrix=pymupdf.Matrix(
                min(300 / doc[0].rect.width, 400 / doc[0].rect.height),
                min(300 / doc[0].rect.width, 400 / doc[0].rect.height),
            )
        )
        .tobytes("png")
    )
    return {
        "pageCount": doc.page_count,
        "title": meta.get("title") or "",
        "author": meta.get("author") or "",
        "toc": doc.get_toc(),
        "cover": cover,
    }


def make_epub(sections, title, author):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as z:
        z.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        )
        manifest = []
        spine = []
        for i, section in enumerate(sections):
            body = []
            for p in section["paragraphs"]:
                if p.get("text"):
                    body.append(f'<p id="{p["id"]}">{html.escape(p["text"])}</p>')
                if p.get("image"):
                    body.append(f'<img alt="Book illustration" src="{p["image"]}"/>')
            z.writestr(
                f"s{i}.xhtml",
                '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>'
                + html.escape(section["chapter"])
                + "</title></head><body>"
                + "".join(body)
                + "</body></html>",
            )
            manifest.append(
                f'<item id="s{i}" href="s{i}.xhtml" media-type="application/xhtml+xml"/>'
            )
            spine.append(f'<itemref idref="s{i}"/>')
        z.writestr(
            "content.opf",
            '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">aj-library</dc:identifier><dc:title>'
            + html.escape(title)
            + "</dc:title><dc:creator>"
            + html.escape(author)
            + "</dc:creator><dc:language>en</dc:language></metadata><manifest>"
            + "".join(manifest)
            + "</manifest><spine>"
            + "".join(spine)
            + "</spine></package>",
        )
    return output.getvalue()
