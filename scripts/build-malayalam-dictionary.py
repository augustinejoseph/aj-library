"""Convert Olam's enml.tar.gz to the server-hosted offline dictionary."""
import csv
import io
import json
import sys
import tarfile
import unicodedata
from pathlib import Path

entries = {}
with tarfile.open(sys.argv[1]) as archive:
    source = io.TextIOWrapper(archive.extractfile("files/enml"), encoding="utf-8")
    for row in csv.DictReader(source, delimiter="\t"):
        word = unicodedata.normalize("NFC", row["from_content"]).strip().lower()
        word = word.strip(" .,!?:;\"'()[]{}")
        meaning = row["to_content"].strip()
        if not word or not meaning:
            continue
        meanings = entries.setdefault(word, [])
        if meaning not in meanings:
            meanings.append(meaning)
result = {word: "\n".join(meanings) for word, meanings in entries.items()}
assert len(result) > 50000 and "practice" in result
Path(sys.argv[2]).write_text(
    json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
)
print(f"Saved {len(result):,} English headwords with Malayalam meanings.")
