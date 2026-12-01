"""Import one specific MariaDB dump layout as data, never by executing its SQL."""
import gzip, hashlib, re, sqlite3, sys
from pathlib import Path

src, dest = map(Path, sys.argv[1:3])
if dest.exists():
    raise SystemExit("Refusing to overwrite an existing database")
db = sqlite3.connect(dest)
cols = "collection bookNumber babID englishBabNumber arabicBabNumber hadithNumber ourHadithNumber arabicURN arabicBabName arabicText arabicgrade1 englishURN englishBabName englishText englishgrade1 last_updated xrefs".split()
types = {"arabicURN":"INTEGER PRIMARY KEY", "englishURN":"INTEGER NOT NULL UNIQUE","ourHadithNumber":"INTEGER NOT NULL"}
db.execute('CREATE TABLE HadithTable ('+', '.join(c+' '+types.get(c,'TEXT') for c in cols)+')')
token = re.compile(r"'((?:[^'\\]|\\.|'')*)'|(NULL|-?\d+(?:\.\d+)?)")
escape = re.compile(r"\\(.)|''")
escapes = {'0':'\0','n':'\n','t':'\t','r':'\r','b':'\b','Z':'\x1a', '\\':'\\', "'":"'",'"':'"', '%':r'\%', '_':r'\_'}
def unescape(m):
    return "'" if m[1] is None else escapes[m[1]]
def parse(s):
    pos=1; row=[]
    while True:
        m=token.match(s,pos)
        if not m: raise ValueError(f"Bad field {len(row)}")
        val=escape.sub(unescape,m[1]) if m[1] is not None else m[2]
        row.append(None if m[2]=='NULL' else val)
        pos=m.end()
        if s[pos]==')':
            assert s[pos+1:] in (',',';') and len(row)==len(cols)
            return row
        assert s[pos]==','
        pos+=1
inside=False; schema=False; names=[]; n=groups=0; batch=[]
insert='INSERT INTO HadithTable VALUES ('+','.join('?'*len(cols))+')'
with gzip.open(src,'rt',encoding='utf8',newline='') as f, db:
    for line in f:
        s=line.rstrip('\r\n')
        if s.startswith('CREATE TABLE '):
            assert s=='CREATE TABLE `HadithTable` (';schema=True
        elif schema:
            m=re.match(r'  `([^`]+)` ',s)
            if m:names.append(m[1])
            if s.startswith(') ENGINE'):schema=False;assert names==cols
        elif s.startswith('INSERT INTO '):
            assert not inside and s=='INSERT INTO `HadithTable` VALUES';inside=True;groups+=1
        elif inside:
            batch.append(parse(s));n+=1
            if len(batch)==256:db.executemany(insert,batch);batch=[]
            if s.endswith(';'):inside=False
        elif s.startswith('('):raise ValueError("Unparsed data")
    db.executemany(insert,batch)
    assert not inside and not schema and names==cols and n and db.execute('select count(*) from HadithTable').fetchone()[0]==n
    db.execute('create index source_number on HadithTable(collection,hadithNumber)')
    db.execute('create index source_book on HadithTable(collection,bookNumber)')
    db.execute('create table import_meta(source_sha256 text, parsed_rows integer, insert_groups integer)')
    db.execute('insert into import_meta values (?,?,?)',(hashlib.sha256(src.read_bytes()).hexdigest(),n,groups))
assert db.execute('pragma integrity_check').fetchall()==[('ok',)]
print(n,groups,db.execute('select collection,count(*) from HadithTable group by collection').fetchall(),flush=True)
