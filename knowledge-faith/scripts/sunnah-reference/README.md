# Sunnah reference import / matching scripts

Exact executables from the Open Passage ↔ Sunnah.com developer handover. They rebuild the offline SQLite comparison database; they do **not** touch Railway, production, or HadeethEnc records.

For routine monthly sync, prefer the TypeScript entrypoint:

```sh
npm run sync-sunnah-cache -- --local /path/to/HadithTable.sql.gz
```

(`scripts/sync-sunnah-cache.ts` + `scripts/sunnah-cache/`). Live routes never call `api.sunnah.com`.

| Script | Role |
|---|---|
| `import_snapshot.py` | Parse `HadithTable.sql.gz` into SQLite (parameterized inserts). |
| `compare.py` | Signature matching contract for classic-reader keys. |
| `package_database.py` | Assemble tables/indexes/view from compare outputs. |
| `export_reference.py` | Export `linked_reader` CSV/JSON + DDL. |
| `verify.py` | Checksums, integrity, and acceptance counts. |
| `rebuild.sh` | End-to-end offline replay into a **new** directory. |
| `repro_malik.mts` | Offline reproduction of the historical `arabic: null` path. |

Inputs (not committed here): see `knowledge-faith/data/reference/README.md`.
