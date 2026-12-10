"""Pick the sealed products per set from MTGJSON SetList.json (first = hero product).
Usage: select.py SetList.json out.json [imagedir]  – with imagedir only products whose image exists."""
import json,sys,collections,os,re
src,out=sys.argv[1],sys.argv[2]
imgdir=sys.argv[3] if len(sys.argv)>3 else None
d=json.load(open(src))['data']
SKIP_SUB={'mtgo_redemption','secret_lair','secret_lair_bundle','promotional','sample'}
SKIP_CAT={'booster_case','bundle_case','limited_aid_case','subset'}
BOX_ORDER=['play','draft','set','default','collector','jumpstart','theme','arena','premium','vip','six','box_topper']
def rank(p):
  c,s=p.get('category'),p.get('subtype') or ''
  if c=='booster_box': return (0, BOX_ORDER.index(s) if s in BOX_ORDER else 20)
  if c=='bundle': return (1, 0 if s in ('default','fat_pack') else 1)
  if c=='deck' and s=='commander': return (2,0)
  if c in ('multiple_decks','deck_box'): return (3,0)
  if c=='box_set': return (4,0)
  if c=='booster_pack': return (5, BOX_ORDER.index(s) if s in BOX_ORDER else 20)
  if c=='deck': return (6,0)
  if c=='kit': return (7,0)
  if c=='limited_aid_tool': return (8,0)
  return (9,0)
KIND={'booster_box':'Display','bundle':'Bundle','booster_pack':'Booster','deck':'Deck','multiple_decks':'Decks','deck_box':'Deck-Box','box_set':'Box','kit':'Kit','limited_aid_tool':'Pre-Release'}
res={}
for s in d:
  code=s['code'].lower().rstrip('_')
  ps=[]
  seen=set()
  for p in s.get('sealedProduct') or []:
    tid=(p.get('identifiers') or {}).get('tcgplayerProductId')
    if not tid or tid in seen: continue
    if p.get('category') in SKIP_CAT or (p.get('subtype') or '') in SKIP_SUB: continue
    n=p.get('name','')
    if 'Case' in n.split() or 'MTGO' in n or 'Minimal Packaging' in n: continue
    seen.add(tid)
    ps.append(p)
  ps.sort(key=lambda p:(rank(p), p.get('name','')))
  if not ps: continue
  if imgdir: ps=[p for p in ps if os.path.exists(os.path.join(imgdir, p['identifiers']['tcgplayerProductId']+'.webp'))]
  if not ps: continue
  def short(n):
    for pre in (s['name'], s['name'].split(':')[0], 'Secret Lair'):
      if n.lower().startswith(pre.lower()+' ') and len(n)>len(pre)+3: return n[len(pre):].strip(' -:')
    return n
  res[code]=[{'id':int(p['identifiers']['tcgplayerProductId']),'name':short(p['name']),'kind':KIND.get(p['category'],'Produkt')} for p in ps[:12]]
json.dump(res,open(out,'w'),ensure_ascii=False,separators=(',',':'))
print('sets',len(res),'images',sum(len(v) for v in res.values()), 'heroes', len(res))
print(collections.Counter(v[0]['kind'] for v in res.values()))
for c in ['mkm','fin','ltr','one','lea','c21','sld','fdn']: print(c, [x['name'] for x in res.get(c,[])][:5])
print('bytes', os.path.getsize(out))
