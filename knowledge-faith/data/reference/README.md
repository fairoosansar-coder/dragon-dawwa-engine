# Sunnah.com reference mapping (read-only)

This folder ships the **accepted** Open Passage ↔ Sunnah.com dual-reference map and the DDL used to produce it. It does **not** overwrite Open Passage text, URLs, grades, or HadeethEnc Tamil/Sinhala records.

## Shipped artifacts

| File | Purpose |
|---|---|
| `sunnah-linked-map.json.gz` | 27,837 accepted links only (`text-same-number` + `text-different-number`). Keys are `op_collection\\top_number`. `sunnahNumber` stays a **string** (e.g. `"8 a"`, `"402b"`). Plain `.json` is optional locally. |
| `summary.json` | Import/match counts from the handover verifier. |
| `sunnah-reference.sql` / `linked_reader.sql` | SQLite DDL for the full offline DB + `linked_reader` view. |

## What is intentionally absent

- **8,635 unresolved classic-reader keys** — not present in the map (stay unlinked).
- **All Muwatta Malik reader keys** — dump had no `malik` collection; stay unlinked.
- **Encyclopedia Tamil/Sinhala HadeethEnc candidates** — review-only; never applied.
- **`sunnah-reference.sqlite` (~124 MB)** — not committed. Gitignore excludes `*.sqlite` / `*.sqlite-*` under this tree.

## Rebuild the full SQLite offline

Requires the developer handover package (or equivalent inputs):

1. `HadithTable.sql.gz` (Sunnah.com dump; digest `1cbd4665…`)
2. Pinned `editions/*.json` from hadith-api
3. Optional `hadeethenc-seed.sqlite` for the encyclopedia queue only

From a copy of the handover package:

```sh
# Argument MUST be a new directory. Does not edit the shipped database.
sh scripts/sunnah-reference/rebuild.sh /tmp/open-passage-sunnah-replay
```

Or, with the handover root as cwd (scripts there mirror `knowledge-faith/scripts/sunnah-reference/`):

```sh
python3 scripts/verify.py
sqlite3 -readonly sunnah-reference.sqlite "PRAGMA integrity_check;"
```

Expected acceptance counts:

- 44,896 Sunnah.com rows
- 27,837 unique Open Passage links (21,962 same-number + 5,875 different-number, including all 5,797 Sahih Muslim different-number)
- 8,635 unresolved keys unlinked
- 0 accepted URN reuse

Reference runtime from the handover: CPython ≥3.11 preferred (`hashlib.file_digest`), SQLite 3.x. Do not run Python with `-O`.

## Runtime use in Open Passage

`src/server/sunnahReference.ts` loads `sunnah-linked-map.json` and attaches optional `sunnahCollection` / `sunnahNumber` / `arabicURN` on classic-reader API responses. Native `collection` / `number` / text / grades are never replaced.
