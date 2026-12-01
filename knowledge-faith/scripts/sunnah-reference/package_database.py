"""Embed the completed comparison in the private SQLite reference, without changing source rows."""
import csv, sqlite3, sys
from pathlib import Path
db=sqlite3.connect(sys.argv[1]);out=Path(sys.argv[2])
with db:
    for file,table in [('classic-crosswalk','classic_crosswalk'),('encyclopedia-candidates','encyclopedia_candidates'),('classic-counts','classic_counts'),('sunnah-coverage','sunnah_coverage'),('edition-manifest','edition_manifest')]:
        with (out/(file+'.csv')).open() as f:
            data=csv.reader(f);header=next(data)
            db.execute(f'create table {table} ('+', '.join('"'+x+'" TEXT' for x in header)+')')
            db.executemany(f'insert into {table} values ('+','.join('?'*len(header))+')',([v or None for v in row] for row in data))
    db.execute('create unique index reader_key on classic_crosswalk(op_collection,op_number)')
    db.execute('create unique index accepted_urn on classic_crosswalk(sunnah_arabicURN) where sunnah_arabicURN is not null')
    db.execute('create unique index encyclopedia_key on encyclopedia_candidates(language,hadeethenc_id)')
    db.execute("""create view linked_reader as select c.op_collection,c.op_number,c.status,c.unique_normalized_text_language,s.*
                  from classic_crosswalk c join HadithTable s on c.sunnah_arabicURN=cast(s.arabicURN as text)""")
    assert db.execute('select count(*) from linked_reader').fetchone()[0]==db.execute('select count(*) from classic_crosswalk where status like "text-%"').fetchone()[0]
assert db.execute('pragma integrity_check').fetchall()==[('ok',)]
print('read-back verification:',db.execute('select (select count(*) from HadithTable),(select count(*) from classic_crosswalk),(select count(*) from linked_reader),(select count(*) from encyclopedia_candidates)').fetchone())
