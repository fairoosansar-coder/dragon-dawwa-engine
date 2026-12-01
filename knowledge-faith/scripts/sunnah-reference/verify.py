"""Check all shipped checksums, indices, aggregates and every CSV/JSON view row."""
import csv, hashlib, itertools, json, sqlite3, sys
from collections import Counter
from pathlib import Path
root=Path(__file__).resolve().parents[1]
if not __debug__: raise RuntimeError('Run without python -O')
def ro(p):
    db=sqlite3.connect(p.resolve().as_uri()+'?mode=ro',uri=True);db.row_factory=sqlite3.Row
    return db
db=ro(root/'sunnah-reference.sqlite')
def hashfile(p):
    with p.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
for line in (root/'SHA256SUMS').read_text().splitlines():
    digest,name=line.split('  ',1);assert hashfile(root/name)==digest,name
assert db.execute('pragma integrity_check').fetchone()[0]=='ok'
assert db.execute('select count(*) from HadithTable').fetchone()[0]==44896
assert db.execute('select count(*) from classic_crosswalk').fetchone()[0]==36472
assert db.execute('select count(distinct arabicURN) from linked_reader').fetchone()[0]==27837
counts=dict(db.execute('select status,count(*) from classic_crosswalk group by status'))
assert counts['text-same-number']==21962 and counts['text-different-number']==5875
assert sum(n for k,n in counts.items() if not k.startswith('text-'))==8635
assert db.execute('select count(*) from encyclopedia_candidates').fetchone()[0]==2055
assert db.execute('select count(*) from encyclopedia_candidates where status="single-text-candidate"').fetchone()[0]==3
expected=sqlite3.connect(':memory:')
expected.executescript((root/'schema/sunnah-reference.sql').read_text())
q='select type,name,sql from sqlite_schema where sql is not null order by name'
assert expected.execute(q).fetchall()==[tuple(r) for r in db.execute(q)]
def jsonrows(f):
    assert next(f).strip()=='['
    for s in f:
        if s.strip()==']': return
        yield json.loads(s.rstrip('\r\n').removesuffix(','))
    raise ValueError('unclosed JSON array')
csv.field_size_limit(16_000_000)
with (root/'exports/linked_reader.csv').open(newline='',encoding='utf8') as c, (root/'exports/linked_reader.json').open(encoding='utf8') as j:
    rd=csv.DictReader(c);n=0
    for dbrow,cr,jr in itertools.zip_longest(db.execute('select * from linked_reader order by arabicURN'),rd,jsonrows(j)):
        d=dict(dbrow);assert list(d)==rd.fieldnames and d==jr
        assert {k:'' if v is None else str(v) for k,v in d.items()}==cr
        n+=1
    assert n==27837
print('OK: checksums, SQLite integrity/DDL, 44,896 source rows, 27,837 matched (5,875 different-number), 8,635 unresolved, 2,055 review rows, and both full view exports.')
