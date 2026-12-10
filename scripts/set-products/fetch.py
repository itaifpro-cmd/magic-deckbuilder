"""Download TCGplayer product images, make the white backdrop transparent, trim, save as WebP."""
import json, sys, os, io, time, urllib.request, concurrent.futures as cf
from PIL import Image, ImageDraw, ImageFilter
products, outdir = sys.argv[1], sys.argv[2]
only = int(sys.argv[3]) if len(sys.argv) > 3 else 0
os.makedirs(outdir, exist_ok=True)
data = json.load(open(products))
jobs = []
for code, ps in data.items():
    for i, p in enumerate(ps):
        jobs.append((p['id'], i == 0))
jobs = list(dict(jobs[::-1]).items())[::-1]  # dedupe, hero wins
if only: jobs = jobs[:only]
def process(raw, hero):
    im = Image.open(io.BytesIO(raw)).convert('RGBA')
    m = 560 if hero else 320
    im.thumbnail((m * 3 // 2, m * 3 // 2), Image.LANCZOS)  # erst verkleinern, dann freistellen (schneller)
    w, h = im.size
    px = im.load()
    seeds = [(x, 0) for x in range(0, w, 8)] + [(x, h - 1) for x in range(0, w, 8)] + [(0, y) for y in range(0, h, 8)] + [(w - 1, y) for y in range(0, h, 8)]
    for s in seeds:
        r, g, b, a = px[s]
        if a and r > 235 and g > 235 and b > 235:
            ImageDraw.floodfill(im, s, (255, 255, 255, 0), thresh=26)
    alpha = im.getchannel('A')
    if alpha.getextrema()[0] == 0:
        im.putalpha(alpha.filter(ImageFilter.MinFilter(3)))  # 1px weniger Rand – kein heller Saum
    bbox = im.getchannel('A').getbbox()
    if bbox: im = im.crop(bbox)
    im.thumbnail((m, m), Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'WEBP', quality=80, method=6)
    return buf.getvalue()
def one(job):
    pid, hero = job
    dst = os.path.join(outdir, f'{pid}.webp')
    if os.path.exists(dst): return pid, 'skip', 0
    url = f'https://tcgplayer-cdn.tcgplayer.com/product/{pid}_in_{"1000x1000" if hero else "400x400"}.jpg'
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'CommandZone-setimages/1.0'})
            raw = urllib.request.urlopen(req, timeout=30).read()
            out = process(raw, hero)
            open(dst, 'wb').write(out)
            return pid, 'ok', len(out)
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return pid, 'missing', 0  # S3 answers AccessDenied for missing images
            time.sleep(1.5 * (attempt + 1))
        except Exception as e:
            err = e; time.sleep(1.5 * (attempt + 1))
    return pid, 'fail', 0
stats = {}; total = 0; n = 0
with cf.ProcessPoolExecutor(6) as ex:
    for pid, st, size in ex.map(one, jobs, chunksize=4):
        stats[st] = stats.get(st, 0) + 1; total += size; n += 1
        if st in ('missing', 'fail'): print(st, pid, flush=True)
        if n % 100 == 0: print('progress', n, len(jobs), stats, round(total / 1e6, 1), 'MB', flush=True)
print('done', stats, round(total / 1e6, 1), 'MB')
