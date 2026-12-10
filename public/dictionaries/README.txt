English dictionary: Webster's Unabridged English Dictionary, 86,035 entries.
Source: https://github.com/adambom/dictionary/blob/master/dictionary.json
Downloaded 2026-12-10. Keys normalized to lowercase; punctuation-only entries excluded; definitions unchanged.
Derivative data copyright (c) 2013 Adam Savitzky, MIT license (see LICENSE.txt).
Historical dictionary: some definitions are dated, incomplete, or contain transcription errors.
The app downloads dictionary assets when loading the library and caches them in IndexedDB.
Subsequent launches and lookups reuse the local data without definition API calls.
English and Malayalam download automatically, are cached on the device, and are reused offline.

Malayalam meanings for English words: Olam English-Malayalam dataset.
Source and attribution: https://olam.in/p/open/enml
Download: https://olam.in/files/enml.tar.gz
Downloaded 2026-12-10. This derived dictionary remains available under ODbL 1.0;
see ODbL.txt or https://opendatacommons.org/licenses/odbl/1-0/.
Changes: normalized English headwords, grouped distinct Malayalam definitions,
removed part-of-speech tags, and converted tab-separated rows to compact JSON.
The complete derived database is served at /dictionaries/ml.json.
Rebuild: python3 scripts/build-malayalam-dictionary.py enml.tar.gz public/dictionaries/ml.json
