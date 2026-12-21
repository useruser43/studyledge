"""Download the extra sources in sources.txt into ~/.cache/drillion/more/.

  python3 scripts/drillion/fetch_more.py            everything not downloaded yet
  python3 scripts/drillion/fetch_more.py --views    readership counts (how familiar an answer is)

Wikipedia and Wiktionary categories come through PetScan, the fan wikis directly.
One request at a time per site, waiting when it asks us to. Only page names and
their redirects (other names) are kept, no article text.
"""
import gzip, json, pathlib, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

HERE = pathlib.Path(__file__).parent
CACHE = pathlib.Path.home() / '.cache/drillion'
OUT = CACHE / 'more'
UA = {'User-Agent': 'wordlist-builder/1.0'}
API = {'w': 'https://en.wiktionary.org/w/api.php', 'p': 'https://en.wikipedia.org/w/api.php', 'mc': 'https://minecraft.wiki/api.php', 'ma': 'https://www.mariowiki.com/api.php',
       **{k: f'https://{v}.fandom.com/api.php' for k, v in {'sb': 'spongebob', 'si': 'simpsons', 'hp': 'harrypotter', 'sw': 'starwars'}.items()}}

def wanted():
    """[(prompt, wiki, category, levels)]"""
    out = []
    for line in (HERE / 'sources.txt').read_text().splitlines():
        if line.strip() and not line.startswith('#'):
            id, rest = line.split(':', 1)
            for s in rest.split():
                wiki, cat = s.split(':', 1); m = re.search(r'/(\d)$', cat)
                out.append((id, wiki, cat[:m.start()] if m else cat, int(m[1]) if m else 0))
    return out
title = lambda wiki, cat: 'Category:' + ('en:' if wiki == 'w' else '') + cat.replace('_', ' ')
path = lambda wiki, cat: OUT / f"{wiki}-{re.sub(r'[^A-Za-z0-9]+', '_', cat)}.json"

last = {}
def ask(wiki, **q):
    for k in range(6):
        time.sleep(max(0, last.get(wiki, 0) + 0.6 - time.time()))
        last[wiki] = time.time()
        try:
            r = urllib.request.Request(API[wiki] + '?' + urllib.parse.urlencode({'action': 'query', 'format': 'json', 'maxlag': 5, **q}), headers=UA)
            d = json.load(urllib.request.urlopen(r, timeout=40))
            if 'error' in d: time.sleep(5); continue
            return d
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503): raise
            time.sleep(min(60, int(e.headers.get('Retry-After') or 10 * (k + 1))))
    raise RuntimeError(f'{wiki}: gave up')

def pages(wiki, cat):
    """A category's pages with their redirects, and its subcategories. Cached."""
    f = path(wiki, cat)
    if f.exists(): return json.loads(f.read_text())
    got, subs, more = {}, [], {}
    while True:
        d = ask(wiki, generator='categorymembers', gcmtitle=title(wiki, cat), gcmtype='page|subcat', gcmlimit=500, prop='redirects', rdlimit=500, rdnamespace=0, **more)
        for p in d.get('query', {}).get('pages', {}).values():
            if p['ns'] == 14: subs.append(p['title'].split(':', 2 if wiki == 'w' else 1)[-1])
            elif p['ns'] == 0: got.setdefault(p['title'], []).extend(r['title'] for r in p.get('redirects', []))
        if 'continue' not in d: break
        more = d['continue']
    r = {'pages': got, 'subs': sorted(set(subs))}
    f.write_text(json.dumps(r, ensure_ascii=False)); return r

def tree(wiki, cat, levels):
    todo, seen = [(cat, levels)], set()
    while todo:
        c, n = todo.pop()
        if c in seen: continue
        seen.add(c); r = pages(wiki, c)
        if n: todo += [(s, n - 1) for s in r['subs']]
    return seen

def petscan(id, wiki, cats):
    """Every page in these Wikipedia or Wiktionary categories, in one request."""
    f = OUT / f'{wiki}-{id}.json'
    if f.exists(): return
    q = {'language': 'en', 'project': {'w': 'wiktionary', 'p': 'wikipedia'}[wiki], 'categories': '\n'.join(f"{title(wiki, c).split(':', 1)[1]}|{n}" for c, n in cats),
         'combination': 'union', 'ns[0]': 1, 'format': 'json', 'sparse': 1, 'doit': 1}
    for k in range(3):
        try: got = json.load(urllib.request.urlopen(urllib.request.Request('https://petscan.toolforge.org/', urllib.parse.urlencode(q).encode(), UA), timeout=90)); break
        except Exception as e:
            if k == 2: return print(f'{wiki}-{id} FAILED {e!r}'[:120], flush=True)
            time.sleep(8)
    f.write_text(json.dumps([t.replace('_', ' ') for t in got['*'][0]['a']['*']], ensure_ascii=False)); time.sleep(1)

def lemmas():
    """Every English dictionary word on Wiktionary: newer than the ENABLE list (selfie, vlog)."""
    f = OUT / 'lemmas.json'
    if f.exists(): return
    q = {'language': 'en', 'project': 'wiktionary', 'categories': 'English lemmas|0', 'combination': 'union', 'ns[0]': 1, 'format': 'json', 'sparse': 1, 'doit': 1}
    got = json.load(urllib.request.urlopen(urllib.request.Request('https://petscan.toolforge.org/', urllib.parse.urlencode(q).encode(), UA), timeout=180))
    f.write_text(json.dumps(sorted({t for t in got['*'][0]['a']['*'] if re.fullmatch('[a-z]{2,24}', t)})))

def aliases():
    """Other names for the Wikipedia pages found, from Wikidata (CC0)."""
    f = OUT / 'aliases.json'; have = json.loads(f.read_text()) if f.exists() else {}
    read = json.loads((CACHE / 'views.json').read_text())  # there are too many films nobody looks up
    todo = sorted({t for g in OUT.glob('p-*.json') for t in json.loads(g.read_text()) if g.stem != 'p-film' or read.get(t.replace(' ', '_'))} - set(have))
    print(len(todo), 'pages need other names', flush=True)
    def batch(ts):
        v = ' '.join(json.dumps(t, ensure_ascii=False) + '@en' for t in ts)
        q = ('PREFIX schema: <http://schema.org/> PREFIX skos: <http://www.w3.org/2004/02/skos/core#> SELECT ?t (GROUP_CONCAT(?a;separator="|") AS ?al) WHERE {'
             f'VALUES ?t {{{v}}} ?p schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?i. ?i skos:altLabel ?a. FILTER(LANG(?a)="en")}} GROUP BY ?t')
        for k in range(4):
            try:
                r = urllib.request.Request('https://qlever.dev/api/wikidata', urllib.parse.urlencode({'query': q}).encode(), {**UA, 'Accept': 'application/sparql-results+json'})
                got = {b['t']['value']: b['al']['value'].split('|') for b in json.load(urllib.request.urlopen(r, timeout=60))['results']['bindings']}
                return {t: got.get(t, []) for t in ts}
            except Exception as e: err = e; time.sleep(int(getattr(e, 'headers', {}).get('Retry-After') or 10) if hasattr(e, 'headers') else 5)
        print(f'aliases FAILED {err!r}'[:150], flush=True); return {}
    with ThreadPoolExecutor(2) as p:
        for got in p.map(batch, [todo[i:i + 2000] for i in range(0, len(todo), 2000)]): have.update(got)
    f.write_text(json.dumps(have, ensure_ascii=False)); print(len(have), 'done', flush=True)

def hour(stamp):
    """One hour of English Wikipedia reading: {page name: readers}."""
    u = f'https://dumps.wikimedia.org/other/pageviews/{stamp[:4]}/{stamp[:4]}-{stamp[4:6]}/pageviews-{stamp}0000.gz'
    got = {}
    with gzip.open(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60), 'rt', errors='replace') as f:
        for line in f:
            if line.startswith(('en ', 'en.m ')):
                x = line.split(' ')
                if len(x) == 4 and ':' not in x[1][:12]: got[x[1]] = got.get(x[1], 0) + int(x[2])
    print(stamp, len(got), flush=True)
    return got

def views():
    """An hour from each month of the year, added up per page without its best month:
    a week in the news should not make something look familiar."""
    total, best = {}, {}
    stamps = [f'2026{m:02}{d:02}-{h:02}' for m, d, h in zip(range(1, 13), (14, 7, 19, 11, 23, 10, 18, 5, 16, 24, 12, 9), (18, 1, 21, 15, 23, 19, 2, 17, 20, 0, 22, 16))]
    with ProcessPoolExecutor(2) as p:
        for got in p.map(hour, stamps):
            for k, v in got.items():
                total[k] = total.get(k, 0) + v
                if v > best.get(k, 0): best[k] = v
    (CACHE / 'views.json').write_text(json.dumps({k: v - best[k] for k, v in total.items() if v - best[k] > 1}, ensure_ascii=False))

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    if '--views' in sys.argv: views(); sys.exit()
    groups = {}
    for id, w, c, n in wanted(): groups.setdefault((w, id), []).append((c, n))
    def fill(wiki):
        for (w, id), cats in groups.items():
            if w != wiki: continue
            if w in 'wp': petscan(id, w, cats); continue
            for c, n in cats:
                try: tree(w, c, n)
                except Exception as e: print(f'{w}:{c} FAILED {e!r}'[:150], flush=True)
        return f'{wiki} done'
    with ThreadPoolExecutor(8) as p:
        for line in p.map(fill, API): print(line, flush=True)
    lemmas(); aliases()
