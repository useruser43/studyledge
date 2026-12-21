"""Download the open data behind Drillion's answer lists into ~/.cache/drillion.

  python3 scripts/drillion/fetch.py            everything not downloaded yet
  python3 scripts/drillion/fetch.py river lake  only these

Wikidata is CC0, read through QLever (a fast public copy; Wikidata's own
server times out on these). `n` is how many languages have an article, `t` the
English Wikipedia page (its readership is how familiar an answer is: fetch_more.py). Names spelled the same everywhere (Lionel Messi, Titanic) only have a
"mul" label, so both are read. Words: ENABLE (public domain) with Norvig's web word counts.
"""
import json, pathlib, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

OUT = pathlib.Path.home() / '.cache/drillion'
UA = {'User-Agent': 'wordlist-builder/1.0', 'Accept': 'application/sparql-results+json'}

def of(q, least=3, limit=2500, deep=True):
    path = 'wdt:P31/wdt:P279*' if deep else 'wdt:P31'
    return f'?i {path} wd:{q}; wikibase:sitelinks ?n. FILTER(?n>={least})', limit
def job(q, least, limit=2500):
    return f'?i wdt:P106 wd:{q}; wikibase:sitelinks ?n. FILTER(?n>={least})', limit
def taxon(q, least, limit=4000):
    return f'?i wdt:P171* wd:{q}; wikibase:sitelinks ?n. FILTER(?n>={least})', limit

PRE = ('PREFIX schema: <http://schema.org/> PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX wikibase: <http://wikiba.se/ontology#> '
       'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX skos: <http://www.w3.org/2004/02/skos/core#> ')

Q = {
 'country': ('?i wdt:P31 wd:Q3624078; wikibase:sitelinks ?n. FILTER NOT EXISTS{?i wdt:P576 ?e} OPTIONAL{?i wdt:P30 ?c. ?c rdfs:label ?x. FILTER(LANG(?x)="en")}', 900),
 'capital': ('?s wdt:P31 wd:Q3624078; wdt:P36 ?i. FILTER NOT EXISTS{?s wdt:P576 ?e} ?i wikibase:sitelinks ?n. OPTIONAL{?s wdt:P30 ?c. ?c rdfs:label ?x. FILTER(LANG(?x)="en")}', 900),
 'statecap': ('?s wdt:P31 wd:Q35657; wdt:P36 ?i. ?i wikibase:sitelinks ?n', 100),
 'river': of('Q4022', 8, 4500, False), 'mountain': of('Q8502', 8, 4500, False), 'lake': of('Q23397', 6, 3500),
 'island': of('Q23442', 9, 4500), 'desert': of('Q8514', 3, 900), 'volcano': of('Q8072', 5, 2500), 'sea': of('Q165', 5, 300),
 'uscity': ('VALUES ?t {wd:Q1093829 wd:Q1549591 wd:Q515 wd:Q62049 wd:Q1637706 wd:Q208511 wd:Q1907114 wd:Q200250} ?i wdt:P31 ?t; wdt:P17 wd:Q30; wikibase:sitelinks ?n. FILTER(?n>=12)', 6000),
 'ukcity': ('VALUES ?t {wd:Q515 wd:Q1549591 wd:Q3957 wd:Q1115575 wd:Q1637706 wd:Q208511 wd:Q18511725 wd:Q1357964 wd:Q200250 wd:Q1907114} ?i wdt:P31 ?t; wdt:P17 wd:Q145; wikibase:sitelinks ?n. FILTER(?n>=6)', 3500),
 'bigcity': ('VALUES ?t {wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q208511 wd:Q174844 wd:Q5119 wd:Q515 wd:Q2264924 wd:Q1907114} ?i wdt:P31 ?t; wikibase:sitelinks ?n. FILTER(?n>=35)', 5000),
 'element': of('Q11344', 20, 130, False), 'mineral': of('Q12089225', 4, 4000, False), 'constellation': of('Q8928', 20, 100, False),
 'moon': of('Q2537', 8, 400), 'dogbreed': of('Q39367', 3, 800, False), 'catbreed': of('Q43577', 3, 200, False), 'horsebreed': of('Q1160573', 3, 600),
 'cheese': of('Q10943', 2, 1200), 'pasta': of('Q178', 2, 300), 'programming': of('Q9143', 2, 1500), 'instrument': of('Q34379', 2, 3000),
 'genre': of('Q188451', 3, 3000, False), 'sport': of('Q31629', 3, 1800, False), 'airline': of('Q46970', 3, 3000, False), 'carmaker': of('Q786820', 3, 2000, False),
 'language': of('Q34770', 6, 3500, False), 'currency': of('Q8142', 3, 1500, False), 'greekgod': of('Q22989102', 2, 1200),
 'pokemon': of('Q3966183', 1, 1300), 'typeface': of('Q17451', 1, 900), 'boardgame': of('Q131436', 2, 1500), 'cardgame': of('Q142714', 4, 500),
 'dance': of('Q11639', 5, 500), 'martialart': of('Q11417', 4, 400), 'natpark': ('?i wdt:P31/wdt:P279* wd:Q46169; wdt:P17 wd:Q30; wikibase:sitelinks ?n. FILTER(?n>=12)', 200),
 'bone': of('Q265868', 2, 700), 'phobia': of('Q175854', 3, 200), 'dessert': of('Q182940', 3, 1000), 'bread': of('Q7802', 3, 700), 'soup': of('Q41415', 3, 700),
 'sauce': of('Q178359', 3, 600), 'spice': of('Q42527', 5, 300), 'softdrink': of('Q147538', 3, 500), 'console': of('Q8076', 4, 500),
 'president': ('?i wdt:P39 wd:Q11696; wikibase:sitelinks ?n. FILTER(?n>=60)', 60),
 'film': ('VALUES ?t {wd:Q11424 wd:Q29168811 wd:Q202866 wd:Q24869 wd:Q20650540 wd:Q229390 wd:Q24862} ?i wdt:P31 ?t; wikibase:sitelinks ?n. FILTER(?n>=15)', 9000), 'tv': ('VALUES ?t {wd:Q5398426 wd:Q581714 wd:Q1259759 wd:Q117467246 wd:Q15416 wd:Q100269041 wd:Q1366112 wd:Q399811} ?i wdt:P31 ?t; wikibase:sitelinks ?n. FILTER(?n>=9)', 6000), 'anime': of('Q63952888', 12, 900, False), 'musical': of('Q2743', 4, 500),
 'actor': job('Q33999', 28, 7000), 'singer': ('VALUES ?o {wd:Q177220 wd:Q488205} ?i wdt:P106 ?o; wikibase:sitelinks ?n. FILTER(?n>=10)', 14000), 'rapper': job('Q2252262', 6, 3000), 'band': of('Q215380', 10, 5000, False),
 'composer': job('Q36834', 30, 3500), 'painter': job('Q1028181', 22, 3500), 'physicist': job('Q169470', 22, 2500), 'philosopher': job('Q4964182', 25, 2500),
 'author': job('Q36180', 35, 7000), 'footballer': job('Q937857', 25, 7000), 'basketballer': job('Q3665646', 6, 5000), 'tennis': job('Q10833314', 10, 2500),
 'club': ('VALUES ?t {wd:Q476028 wd:Q103229495 wd:Q15944511 wd:Q20639847 wd:Q847017} ?i wdt:P31 ?t; wikibase:sitelinks ?n. FILTER(?n>=14)', 3500), 'bird': taxon('Q5113', 10, 5000), 'mammal': taxon('Q7377', 10, 5000), 'fish': taxon('Q127282', 8, 6000), 'shark': taxon('Q7372', 6, 700),
 'snake': taxon('Q2102', 4, 2500), 'dinosaur': taxon('Q430', 4, 2500), 'insect': taxon('Q1390', 8, 6000), 'reptile': taxon('Q10811', 10, 4000), 'primate': taxon('Q7380', 6, 1200),
 'treetaxon': ('?i wdt:P31 wd:Q16521; wikibase:sitelinks ?n; wdt:P105 wd:Q34740; wdt:P171* wd:Q25314. FILTER(?n>=20)', 4000),
}

def get(name):
    f = OUT / f'{name}.json'
    if f.exists(): return f'{name} cached'
    where, limit = Q[name]
    q = ('SELECT ?i ?l ?n (SAMPLE(?tt) AS ?t) (GROUP_CONCAT(DISTINCT ?a;separator="|") AS ?al) (GROUP_CONCAT(DISTINCT ?cn;separator="|") AS ?cl) (GROUP_CONCAT(DISTINCT ?x;separator="|") AS ?xs) WHERE {'
         f'{{SELECT DISTINCT ?i ?n ?x WHERE {{{where}}} ORDER BY DESC(?n) LIMIT {limit}}}'
         ' OPTIONAL{?i rdfs:label ?le. FILTER(LANG(?le)="en")} OPTIONAL{?i rdfs:label ?lm. FILTER(LANG(?lm)="mul")} BIND(COALESCE(?le,?lm) AS ?l) FILTER(BOUND(?l)) OPTIONAL{?i skos:altLabel ?a. FILTER(LANG(?a)="en" || LANG(?a)="mul")} OPTIONAL{?i wdt:P1843 ?cn. FILTER(LANG(?cn)="en")} OPTIONAL{?art schema:about ?i; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?tt}} GROUP BY ?i ?l ?n ORDER BY DESC(?n)')
    for k in range(3):
        try:
            r = urllib.request.Request('https://qlever.dev/api/wikidata', urllib.parse.urlencode({'query': PRE + q}).encode(), UA)
            rows = json.load(urllib.request.urlopen(r, timeout=65))['results']['bindings']
            v = lambda b, k: b.get(k, {}).get('value', '')
            f.write_text(json.dumps([{'l': v(b, 'l'), 'n': int(v(b, 'n')), 'a': [x for x in (v(b, 'al') + '|' + v(b, 'cl')).split('|') if x], 'x': v(b, 'xs'), 't': v(b, 't')} for b in rows], ensure_ascii=False))
            return f'{name} {len(rows)}'
        except urllib.error.HTTPError as e:
            err = f'HTTP {e.code}'
            if e.code == 429: time.sleep(int(e.headers.get('Retry-After') or 15))
            else: err += e.read().decode()[:200]; break
        except Exception as e: err = repr(e)[:90]; break
    return f'{name} FAILED {err}'

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for n, u in {'enable.txt': 'https://norvig.com/ngrams/enable1.txt', 'counts.txt': 'https://norvig.com/ngrams/count_1w.txt'}.items():
        if not (OUT / n).exists(): (OUT / n).write_bytes(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': UA['User-Agent']}), timeout=60).read())
    with ThreadPoolExecutor(3) as p:
        for line in p.map(get, sys.argv[1:] or Q): print(line, flush=True)
