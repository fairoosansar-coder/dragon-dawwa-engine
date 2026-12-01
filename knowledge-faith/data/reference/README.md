# Sunnah.com reference mapping (read-only)

This folder ships the **accepted** Open Passage ↔ Sunnah.com dual-reference map and the DDL used to produce it. It does **not** overwrite Open Passage text, URLs, grades, or HadeethEnc Tamil/Sinhala records.

Live reader routes (`src/server/hadith.ts`, `src/server/sunnahReference.ts`) read **only** this local cache. They never call `api.sunnah.com` at request time. `SUNNAH_API_KEY` is for the offline sync script only (never `VITE_*`).

## Monthly / on-demand sync (preferred)

```sh
# Download https://sunnah.com/HadithTable.sql.gz, rebuild SQLite, rematch links
npm run sync-sunnah-cache

# Or with a local dump (Cloudflare may block automated downloads)
npm run sync-sunnah-cache -- --local /path/to/HadithTable.sql.gz

# Optional API backfill for collections missing from the dump (e.g. malik)
# Requires SUNNAH_API_KEY in knowledge-faith/.env (X-API-Key; ≤4 req/sec, 5000/day)
npm run sync-sunnah-cache -- --local /path/to/HadithTable.sql.gz --api-backfill
```

Docs: https://api.sunnah.com · https://sunnah.api-docs.io  
Snapshot: https://sunnah.com/HadithTable.sql.gz

Atomic rebuild: temp SQLite → `PRAGMA integrity_check` → swap into `sunnah-reference.sqlite`. Matcher refreshes `sunnah-linked-map.json.gz`. Hadith numbers like `8 a` / `402b` stay strings; unresolved keys stay unlinked; OP text/grades are never overwritten.

## Shipped artifacts

| File | Purpose |
|---|---|
| `sunnah-linked-map.json.gz` | 27,837 accepted links only (`text-same-number` + `text-different-number`). Keys are `op_collection\\top_number`. `sunnahNumber` stays a **string** (e.g. `"8 a"`, `"402b"`). Plain `.json` is optional locally. |
| `summary.json` | Import/match counts from the handover verifier. |
| `sunnah-reference.sql` / `linked_reader.sql` | SQLite DDL for the full offline DB + `linked_reader` view. |

## What is intentionally absent

- **8,635 unresolved classic-reader keys** — not present in the map (stay unlinked).
- **Muwatta Malik reader keys** — dump-only map has none (stay unlinked). After `--api-backfill` + rematch, accepted Malik links are served from the map like any other collection.
- **Encyclopedia Tamil/Sinhala HadeethEnc candidates** — review-only; never applied.
- **`sunnah-reference.sqlite` (~124 MB)** — not committed. Gitignore excludes `*.sqlite` / `*.sqlite-*` under this tree.

## Rebuild via handover Python scripts (legacy)

Requires the developer handover package (or equivalent inputs):

1. `HadithTable.sql.gz` (Sunnah.com dump; digest `1cbd4665…`)
2. Pinned `editions/*.json` from hadith-api
3. Optional `hadeethenc-seed.sqlite` for the encyclopedia queue only

```sh
sh scripts/sunnah-reference/rebuild.sh /tmp/open-passage-sunnah-replay
```

Expected acceptance counts (dump-only, no Malik API backfill):

- 44,896 Sunnah.com rows
- 27,837 unique Open Passage links (21,962 same-number + 5,875 different-number, including all 5,797 Sahih Muslim different-number)
- 8,635 unresolved keys unlinked
- 0 accepted URN reuse

## Runtime use in Open Passage

`src/server/sunnahReference.ts` loads `sunnah-linked-map.json.gz` and attaches optional `sunnahCollection` / `sunnahNumber` / `arabicURN` on classic-reader API responses. Native `collection` / `number` / text / grades are never replaced.
