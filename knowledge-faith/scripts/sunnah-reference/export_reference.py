"""Export the literal linked_reader view and original schema from a read-only DB."""
import csv, json, sqlite3, sys
from pathlib import Path

root=Path(__file__).resolve().parents[1]
src=Path(sys.argv[1]) if len(sys.argv)>1 else root/'sunnah-reference.sqlite'
out=Path(sys.argv[2]) if len(sys.argv)>2 else root
db=sqlite3.connect(src.resolve().as_uri()+'?mode=ro', uri=True)
db.row_factory=sqlite3.Row
for part in ['exports','schema']: (out/part).mkdir(parents=True,exist_ok=True)
with (out/'schema/sunnah-reference.sql').open('w', encoding='utf8') as f:
    for (sql,) in db.execute('select sql from sqlite_schema where sql is not null order by rowid'):
        f.write(sql+';\n\n')
with (out/'schema/linked_reader.sql').open('w',encoding='utf8') as f:
    f.write(db.execute("select sql from sqlite_schema where type='view' and name='linked_reader'").fetchone()[0]+';\n')
with (out/'exports/linked_reader.csv').open('w',newline='',encoding='utf8') as c, (out/'exports/linked_reader.json').open('w',encoding='utf8') as j:
    rows=db.execute('SELECT * FROM linked_reader ORDER BY arabicURN')
    writer=csv.writer(c); writer.writerow([d[0] for d in rows.description])
    j.write('[\n')
    for i,r in enumerate(rows):
        writer.writerow(tuple(r));j.write((',\n' if i else '')+json.dumps(dict(r),ensure_ascii=False,separators=(',',':')))
    j.write('\n]\n')
