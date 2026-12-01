"""Compare offline sources. All output goes to a new audit directory, not to an app."""
import csv, hashlib, html, json, re, sqlite3, sys, unicodedata as U
from pathlib import Path
from collections import Counter, defaultdict
from functools import lru_cache

dbpath, srcdir, manifest, seed, out = map(Path,sys.argv[1:6])
out.mkdir(exist_ok=False)
def ro(p):
    db=sqlite3.connect(p.resolve().as_uri()+'?mode=ro',uri=True)
    db.row_factory=sqlite3.Row
    return db
db=ro(dbpath)
def save(name, cols, rows):
    with (out/name).open('w',newline='',encoding='utf8') as f:
        w=csv.writer(f);w.writerow(cols);w.writerows(rows)
def sh(b):return hashlib.sha256(b).hexdigest()
tags=re.compile(r'</?[A-Za-z][^>]*>|\[/?(?:narrator|prematn|matn|postmatn|sanad|isnad|grade|footnote|comment)(?:\s+[^\]]*)?\]',re.I)
@lru_cache(maxsize=16384)
def letters(c):
    return c if c.isalnum() and c!='ـ' else ''
def sig(t):
    t=U.normalize('NFKD',html.unescape(tags.sub(' ',t or '')).casefold())
    # Exact on the normalized character stream, never fuzzy matching or translation.
    t=''.join(map(letters,t))
    return sh(t.encode()) if len(t)>=24 else ''
def col(r):
    if r['collection']=='forty':return {'1':'nawawi','2':'qudsi'}.get(r['bookNumber'],'forty/3')
    return r['collection']
def txt(v):return str(v) if v is not None else ''
editions=dict(x.split('\t') for x in manifest.read_text().splitlines())
op={}; files=[]; seen={}; ambiguous_editions=set()
for f in sorted(srcdir.glob('*.json')):
    l,c=f.stem.split('-',1);b=f.read_bytes();git=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
    assert git==editions[f.stem+'.min.json'], f.name
    js=json.loads(b);files.append((f.stem,git,sh(b),len(js['hadiths'])))
    for r in js['hadiths']:
        n=str(r['hadithnumber']);row=op.setdefault((c,n),{}); k=(c,n,l)
        if k in seen:ambiguous_editions.add((c,n))
        seen[k]=1
        row[l]=(sig(r['text']),bool(r['text'].strip()),str((r.get('reference') or {}).get('book','')),r.get('grades') or [])
assert len(files)==20
save('edition-manifest.csv',['edition','git_blob','sha256','source_rows'],files)
table=list(db.execute('select * from HadithTable')); bynum=defaultdict(set);idx=defaultdict(set); rindex=defaultdict(set); encidx=defaultdict(set); urnmap={}; srccount=Counter()
for r in table:
    c=col(r);u=r['arabicURN'];urnmap[u]=r;srccount[c]+=1
    bynum[c,r['hadithNumber']].add(u)
    for l,f in [('ara','arabicText'),('eng','englishText')]:
        h=sig(r[f])
        if h:idx[c,l,h].add(u)
        if h and l=='ara':encidx[h].add(u)
    for m in re.finditer(r'\[matn\](.*?)\[/matn\]',r['arabicText'] or '',re.S|re.I):
        h=sig(m[1])
        if h:encidx[h].add(u)
for (c,n),row in op.items():
    for l in ['ara','eng']:
        h=row.get(l,('',))[0]
        if h:rindex[c,l,h].add(n)
stats=defaultdict(Counter); result=[]; matched=set(); degrees=Counter(); examples=defaultdict(list)
for (c,n),row in op.items():
    s=stats[c];s['entries']+=1
    strict=set();allc=set();methods=[]
    for l in ['ara','eng','tam']:
        h,filled,_,_=row.get(l,('',False,'',[]));s[l]+=filled
        if l=='tam' or not h:continue
        found=idx[c,l,h];allc.update(found)
        if len(found)==1 and len(rindex[c,l,h])==1:
            strict.update(found);methods.append(l)
    same=bynum[c,n]
    if c not in srccount:status='no-source-collection'
    elif (c,n) in ambiguous_editions or len(strict)>1 or (strict and allc-strict) or (allc and not strict):status='ambiguous-text-or-reader-key'
    elif len(strict)==1:status='text-same-number' if strict & same else 'text-different-number'
    elif len(same)>1:status='ambiguous-number-only'
    elif same:status='number-only-unverified'
    else:status='no-exact-link'
    u=next(iter(strict)) if status.startswith('text-') else None
    s[status]+=1
    ref=urnmap[u] if u is not None else None
    if ref is not None:
        matched.add(u);degrees[u]+=1
        if row.get('eng',('',False,'',[]))[3]:s['opgrades']+=1
        if (ref['englishgrade1'] or '').strip():s['sourcegrades']+=1
    rec=[c,n,status,'+'.join(methods) if u is not None else '',u,ref['hadithNumber'] if ref else '',ref['bookNumber'] if ref else '',row.get('eng',('','','',[]))[2],';'.join(map(str,sorted(same))),';'.join(map(str,sorted(allc)))]
    result.append(rec)
    if len(examples[status])<5:examples[status].append(rec[:7])
save('classic-crosswalk.csv',['op_collection','op_number','status','unique_normalized_text_language','sunnah_arabicURN','sunnah_hadithNumber','sunnah_book','op_english_book','same_number_candidate_urns','any_exact_text_candidate_urns'],result)
categories=['text-same-number','text-different-number','ambiguous-text-or-reader-key','ambiguous-number-only','number-only-unverified','no-exact-link','no-source-collection']
save('classic-counts.csv',['collection','reader_keys','source_rows','reader_ar','reader_en','reader_ta']+categories,([c,s['entries'],srccount[c],s['ara'],s['eng'],s['tam']]+[s[k] for k in categories] for c,s in sorted(stats.items())))
source_rows=[]
for c in sorted(srccount):
    us=[r['arabicURN'] for r in table if col(r)==c]
    source_rows.append([c,len(us),sum(u in matched for u in us),len(us)-sum(u in matched for u in us)])
save('sunnah-coverage.csv',['collection_or_forty_partition','source_rows','linked_unique_urns','without_accepted_link'],source_rows)
other=ro(seed); enc=[];encstats=Counter()
for r in other.execute('select lang,id,hadith_text_ar from hadeeth order by lang,id'):
    h=sig(r['hadith_text_ar']);hits=encidx[h] if h else set()
    cls='single-text-candidate' if len(hits)==1 else 'multiple-text-candidates' if hits else 'no-exact-text-candidate'
    encstats[r['lang']+':'+cls]+=1
    enc.append([r['lang'],r['id'],cls,';'.join(map(str,sorted(hits)))])
save('encyclopedia-candidates.csv',['language','hadeethenc_id','status','sunnah_arabicURN_candidates'],enc)
summary=dict(categories=categories,counts=stats,source_counts=srccount,encyclopedia=encstats,encyclopedia_ids=len({r[1] for r in enc}),import_meta=dict(db.execute('select * from import_meta').fetchone()),edition_seed_sha256=sh(seed.read_bytes()),accepted_distinct_urns=len(matched),urns_reused=sum(n>1 for n in degrees.values()),examples=examples)
(out/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
