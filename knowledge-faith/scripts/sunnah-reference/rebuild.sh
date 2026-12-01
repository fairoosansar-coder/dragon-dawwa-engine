#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
OUT=${1:?Choose a NEW directory for an offline rebuild}
mkdir "$OUT"
P=${PYTHON:-python3}
"$P" "$ROOT/scripts/import_snapshot.py" "$ROOT/inputs/HadithTable.sql.gz" "$OUT/sunnah-reference.sqlite"
"$P" "$ROOT/scripts/compare.py" "$OUT/sunnah-reference.sqlite" "$ROOT/inputs/editions" "$ROOT/results/pinned-upstream-blobs.tsv" "$ROOT/inputs/hadeethenc-seed.sqlite" "$OUT/results"
"$P" "$ROOT/scripts/package_database.py" "$OUT/sunnah-reference.sqlite" "$OUT/results"
"$P" "$ROOT/scripts/export_reference.py" "$OUT/sunnah-reference.sqlite" "$OUT"
for f in "$OUT"/results/* "$OUT"/schema/* "$OUT"/exports/*; do
    cmp "$f" "$ROOT/${f#"$OUT"/}"
done
echo "Offline rebuild complete; every regenerated result, schema and view export matches byte-for-byte."
