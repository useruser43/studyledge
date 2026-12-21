"""Build Drillion's answer lists: lists/*.txt (hand-written) + ~/.cache/drillion
(fetch.py, fetch_more.py) -> <title folder>/prompts.js (the prompts) and
lists/<prompt>.js (its answers, loaded when the prompt comes up)

Several open sources are merged per prompt; how often people read an answer's
encyclopedia page decides how familiar it is, so how much it scores. The
hand-written lists set the scale, and block.txt takes out wrong entries.

  python3 scripts/drillion/build.py [--report]

lists/*.txt: '# id | prompt | extra data sets', then tiers T B G M (10 30 60 85),
F (15, cheeky but fair) and D (100, one per prompt). '=' joins alternate names.
Everything else lands in B, G or M by its readership next to the hand-written ones.
Fails if a prompt has no 100-pointer, too few answers, or a banned word.
"""
import codecs, json, pathlib, re, sys, unicodedata

HERE = pathlib.Path(__file__).parent
CACHE = pathlib.Path.home() / '.cache/drillion'
OUT = pathlib.Path.home() / 'Documents/studyledge-files/apps/drillion/prompts.js'
TIERS = 'TFBGMD'  # 10 15 30 60 85 100
# Slurs never count, in any list (rot13, matched as word starts).
SLURS = re.compile(r'\b(' + codecs.decode('avttre|avttn|snttbg|snttvat|snttvrfg|xvxr\\o|xvxrf|fcvp\\o|fcvpf|fcvpx|puvax\\o|puvaxf|puvaxvr|jrgonpx|enturnq|tbbx\\o|tbbxf|qlxr|genaal|ergneqf?\\o|qnexvr|qnexl|qnexrl|cvpxnavaal|uroer|puvanzna|fuvxfn|lvq\\o|lvqf|wvtnobb|pbba\\o|pbbaf\\o|qntb|jbc\\o|jbcf|tbyyvjbt|fnzob\\o|fdhnj', 'rot13') + ')')

def norm(s):  # keep in step with norm() in main.js
    s = unicodedata.normalize('NFKD', s.lower().replace('&', ' and ').replace('ø', 'o').replace('ł', 'l').replace('ß', 'ss').replace('æ', 'ae').replace('đ', 'd').replace('ı', 'i'))
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"['’ʻ`.]", '', s)
    s = re.sub(r'[^a-z0-9+#]+', ' ', s).strip()
    return re.sub(r'^(the|a|an) (?=.)', '', s)

VIEWS = json.loads((CACHE / 'views.json').read_text())
def fam(*titles):
    """How often people read about it: the most-read page with one of these names."""
    return max((VIEWS.get((t[:1].upper() + t[1:]).replace(' ', '_'), 0) for t in titles if t), default=0)
_data = {}
TAXA = set('bird mammal fish shark insect reptile primate treetaxon snake dinosaur'.split())
def data(name):
    """A Wikidata set, most familiar first. n = readership, with the number of language editions to break ties."""
    if name not in _data:
        rows = json.loads((CACHE / f'{name}.json').read_text())
        for r in rows:
            r['l'] = {'Andy Murray Bartoli': 'Marion Bartoli'}.get(r['l'], r['l'])  # vandalised label
            if name in TAXA and r['t']: r['a'].append(r['l']); r['l'] = PAREN.sub('', r['t'])  # Blue whale, not Balaenoptera musculus
            r['n'] = fam(r['t'] or r['l']) + r['n'] / 1000
        _data[name] = sorted(rows, key=lambda r: -r['n'])
    return [dict(r) for r in _data[name]]

ALIASES = json.loads((CACHE / 'more/aliases.json').read_text())
SKIP = re.compile(r'^(Characters in|Types of|Muscles of|Branches of|Progression of|Portrayal of|Classification of|Automobile manufacturers|Dog breed|Shakespearean|List|Lists|Outline|Glossary|Index|Timeline|History|Comparison|Bibliography|Discography|Unreleased songs|Template|Draft)\b|^\d{4}s? in |discography$|filmography$|videography$|\b(characters|family tree|terminology|industry|cuisine)$', re.I)
def more(id):
    """The extra sources of a prompt: [(readership, names)]. A fan wiki's entries get no
    readership (their names are often also something famous), and real people are left out."""
    out = []
    for line in (HERE / 'sources.txt').read_text().splitlines():
        if not line.startswith(id + ':'): continue
        for wiki in sorted({s.split(':')[0] for s in line.split(':', 1)[1].split()}):
            if wiki in 'wp':
                f = CACHE / f'more/{wiki}-{id}.json'
                pages = {t: ALIASES.get(t, []) if wiki == 'p' else [] for t in json.loads(f.read_text())}
            else:
                pages = {}
                for s in line.split(':', 1)[1].split():
                    if s.startswith(wiki + ':'): pages.update(fan(wiki, *(s.split(':', 1)[1].split('/') + ['0'])[:2]))
            for t, also in pages.items():
                if SKIP.search(t) or '/' in t and wiki not in 'wp': continue
                if wiki not in 'wp' and (PAREN.sub('', t) in real_people() or len(t) < 3): continue
                out.append((fam(t) if wiki in 'wp' else 0, names({'l': t, 'a': also})))
    return sorted(out, key=lambda x: -x[0])
_real = set()
def real_people():
    if not _real:
        for s in 'actor singer rapper composer painter physicist philosopher author footballer basketballer tennis band country bigcity uscity'.split(): _real.update(r['l'] for r in data(s))
        for f in 'actorlist singer rapper scientist leader band composer'.split(): _real.update(PAREN.sub('', t) for t in json.loads((CACHE / f'more/p-{f}.json').read_text()))
    return _real
def fan(wiki, cat, levels):
    f = CACHE / f"more/{wiki}-{re.sub(r'[^A-Za-z0-9]+', '_', cat)}.json"
    if not f.exists(): return {}
    d = json.loads(f.read_text()); out = dict(d['pages'])
    if int(levels):
        for s in d['subs']: out.update(fan(wiki, s, int(levels) - 1))
    return out

BLOCK = {}
for _l in (HERE / 'block.txt').read_text().splitlines():
    if ':' in _l and not _l.startswith('#'):
        _i, _w = _l.split(':', 1); BLOCK.setdefault(_i, set()).update(norm(x) for x in _w.split(',') if x.strip())
# Prompts whose answers are names of people, bands or works: "Queen" and "Queen Latifah" are never the same answer.
NAMED = set('singer rapper band composer scientist actorlist nbaplayer author painter philosopher footballer tennis leader film film-one film-the tv tv-one anime sitcom cartoon book showtune swiftsong starwars potter simpsons spongebob mario superhero villain friends instrumentgroup shakespeare god myth disneymovie club airline brand store'.split())
SURNAMES = set('singer rapper composer scientist actorlist nbaplayer author painter philosopher footballer tennis leader'.split())

LATIN = re.compile(r"^[\x20-\x7e\u00a0-\u024f\u1e00-\u1eff’ʻ–]+$")
PAREN = re.compile(r'\s*\([^)]*\)$')
places = False  # while on for the geography prompts: "Monroe, Wisconsin" also counts as "Monroe"
def names(row, suffix=''):
    """An entry's label plus usable aliases, with noisy endings also dropped."""
    out = []
    for s in [row['l'], *row['a']]:
        v = PAREN.sub('', s)
        for v in (v, s, re.sub(r',\s.*$', '', v) if places else v, re.sub(suffix, '', v, flags=re.I) if suffix else v):
            v = v.strip()
            if (2 <= len(v) <= 38 or s == row['l'] and len(v) <= 60) and LATIN.match(v) and v not in out: out.append(v)
    return out or [row['l']]

SMALL = set('a an and at by for from in of on or the to with de la le del di da al el n o vs you\'d'.split())
CAPS = set('mf dj bmw tv usa ii iii iv vi vii viii kfc bts abba ufo ac/dc nwa jfk msg bmx asmr alf ncis csi cpap bhs aol lcd dna gmc mg vw nba nfl bbq blt pb&j rv atv krs-one mc jid xxxtentacion pe ict it'.split())
def title(s):
    """Hand-written answers are lower case in the lists; this is how they are shown."""
    return ' '.join(w.upper() if w in CAPS and s != 'it' else w if i and w in SMALL else w[:1].upper() + w[1:] for i, w in enumerate(s.split(' ')))

class Prompt:
    def __init__(s, id, text): s.id, s.text, s.rows, s.seen, s.row = id, text, [], {}, {}
    def near(s, k):  # the listed form of k, also as a plural
        return k if k in s.seen else k[:-1] if k.endswith('s') and k[:-1] in s.seen else None
    def add(s, tier, forms):
        forms = [f.strip() for f in forms if f.strip()]
        if forms and forms[0].islower(): forms[0] = title(forms[0])
        keys = [k for i, k in enumerate(dict.fromkeys(map(norm, forms))) if k and k not in s.seen and (i == 0 or s.id.startswith('w-') or not s.near(k)) and not SLURS.search(k) and k not in BLOCK.get(s.id, ())]
        if not keys or not norm(forms[0]) or norm(forms[0]) in BLOCK.get(s.id, ()) or norm(forms[0]) in s.seen or SLURS.search(norm(forms[0])): return
        for k in keys: s.seen[k] = forms[0]
        s.row[forms[0]] = [tier, forms[0], [k for k in keys if k != norm(forms[0])]]
        s.rows.append(s.row[forms[0]])
    def extra(s, tier, forms):
        """A data set entry: if it is another name for an answer we have (Canis for
        dog), it joins that answer instead of scoring as something rarer."""
        keys = [k for k in dict.fromkeys(map(norm, forms)) if k and not SLURS.search(k)]
        known = next((s.near(k) for k in (keys[:1] if s.id in NAMED else keys) if s.near(k)), None)
        if known is None: return s.add(tier, forms)
        row = s.row[s.seen[known]]
        for k in keys:
            if not s.near(k) and k not in BLOCK.get(s.id, ()): s.seen[k] = row[1]; row[2].append(k)

PROMPTS = []
def spread(n):  # tier boundaries for a list ranked by familiarity
    return min(max(3, n * .16), 14), min(n * .45, 80 + n * .004), min(n * .78, 400 + n * .02)

def ranked(id, text, rows, gem, top=''):
    """rows: name-lists, most familiar first. top: hand-picked T answers."""
    p = Prompt(id, text); rows = [list(r) for r in rows]
    tops = {norm(t): t.strip() for t in top.split(',') if t.strip()}
    index = {}
    for r in rows:
        for f in r: index.setdefault(norm(f), r)
    head = []
    for t in tops:
        if t not in index: print(f'  note {id}: top answer not in data, added: {t}'); r = [tops[t]]; rows.append(r); index[t] = r
        elif t != norm(index[t][0]): index[t].insert(0, tops[t])  # show the everyday name
        if index[t] not in head: head.append(index[t])
    g = index.get(norm(gem))
    if g is None: g = [gem]
    p.add('D', [gem, *g])
    rest = [r for r in rows if r not in head and r is not g]
    a, b, c = spread(len(rows))
    if head: a = len(head)
    for i, r in enumerate(head + rest): p.add('T' if i < a else 'B' if i < b else 'G' if i < c else 'M', r)
    fill(p); PROMPTS.append(p); return p

def fill(p, sets=()):
    """Add every other source to a prompt, scored against the answers it already has."""
    mid = lambda t: (sorted(fam(r[1], r[1].capitalize()) for r in p.rows if r[0] == t) or [0])
    b, g = (max(1, m[len(m) // 2]) for m in (mid('B'), mid('G')))
    tail = r' (cheese|soup|bread|sauce|music|cat|dog|muscle|bone|horse|dance|pose|river|language|national park|hat)( PDO| PGI)?$'
    rows = [(r['n'], names(r, tail)) for name in sets for r in data(name)] + [(n, names({'l': f[0], 'a': f[1:]}, tail)) for n, f in more(p.id)]
    own = {norm(w) for w in p.text.split()}  # "bread" is no answer to "Name a type of bread"
    for n, f in sorted(rows, key=lambda x: -x[0]):
        if norm(f[0]) not in own: p.extra('B' if n >= b else 'G' if n >= g else 'M', f)

def hand():
    for f in sorted((HERE / 'lists').glob('*.txt')):
        p, extra, later = None, '', []
        def finish():
            if not p: return
            fill(p, [x.strip() for x in extra.split(',') if x.strip()])
            PROMPTS.append(p)
        for line in f.read_text().splitlines():
            if line.startswith('#'):
                finish(); id, text, *x = [v.strip() for v in line[1:].split('|')]
                p, extra = Prompt(id, text), x[0] if x else ''
                block = []
            elif line[:2] in [t + ':' for t in TIERS]:
                forms = [e.split('=') for e in re.split(r',\s*(?=\S)', line[2:].strip())]
                # The gem and the cheeky answers claim their names first.
                for e in forms: p.add(line[0], e)
            elif line.strip(): sys.exit(f'{f.name}: bad line: {line[:60]}')
        finish()

def geo():
    fix = {'Timor-Leste': 'East Timor', "People's Republic of China": 'China', 'Kingdom of the Netherlands': 'Netherlands', 'Kingdom of Denmark': 'Denmark', 'Republic of Ireland': 'Ireland', 'State of Palestine': 'Palestine'}
    more = {'Israel': 'Asia', 'Palestine': 'Asia', 'Taiwan': 'Asia', 'Kosovo': 'Europe', 'Netherlands': 'Europe', 'Denmark': 'Europe', 'Vatican City': 'Europe', 'Ireland': 'Europe'}
    alias = {'United States': 'USA,US,America,United States of America', 'United Kingdom': 'UK,England,Britain,Great Britain,Scotland,Wales,Northern Ireland', 'Czech Republic': 'Czechia', 'Myanmar': 'Burma', 'Ivory Coast': "Cote d'Ivoire", 'Democratic Republic of the Congo': 'DRC,DR Congo,Congo-Kinshasa,Zaire', 'Republic of the Congo': 'Congo,Congo-Brazzaville', 'Eswatini': 'Swaziland', 'Netherlands': 'Holland', 'United Arab Emirates': 'UAE', 'Turkey': 'Türkiye', 'East Timor': 'Timor-Leste', 'North Macedonia': 'Macedonia', 'Cape Verde': 'Cabo Verde', 'The Gambia': 'Gambia', 'The Bahamas': 'Bahamas', 'São Tomé and Príncipe': 'Sao Tome', 'Vatican City': 'Holy See,Vatican', 'Bosnia and Herzegovina': 'Bosnia', 'Trinidad and Tobago': 'Trinidad', 'Papua New Guinea': 'PNG', 'Saint Vincent and the Grenadines': 'St Vincent and the Grenadines,St Vincent', 'Saint Lucia': 'St Lucia', 'Saint Kitts and Nevis': 'St Kitts and Nevis,St Kitts', 'Antigua and Barbuda': 'Antigua', 'Federated States of Micronesia': 'Micronesia', 'Central African Republic': 'CAR', 'South Korea': 'Korea'}
    C = {}
    for r in data('country'):
        n = fix.get(r['l'], r['l']); C.setdefault(n, [r['n'], r['x']])
    for n, x in more.items(): C.setdefault(n, [fam(n), x])
    order = sorted(C, key=lambda n: -C[n][0])
    print('  countries:', len(order), ', '.join(sorted(order)) if '--report' in sys.argv else '')
    F = lambda n: [n, *alias.get(n, '').split(',')]
    cont = lambda x: [n for n in order if x in C[n][1]]
    def cc(id, text, pick, gem, top=''): ranked(id, text, [F(n) for n in pick], gem, top)
    cc('country', 'Name a country', order, 'Nauru', 'United States,Canada,Mexico,France,China,Japan,Germany,Italy,Spain,India,Brazil,Russia,United Kingdom,Australia')
    cc('c-africa', 'Name a country in Africa', cont('Africa'), 'Comoros', 'Egypt,South Africa,Nigeria,Kenya,Morocco,Madagascar,Ethiopia,Ghana')
    cc('c-asia', 'Name a country in Asia', cont('Asia'), 'Bhutan', 'China,Japan,India,South Korea,North Korea,Thailand,Vietnam,Philippines')
    cc('c-europe', 'Name a country in Europe', cont('Europe'), 'San Marino', 'France,Germany,Italy,Spain,United Kingdom,Greece,Poland')
    cc('c-samerica', 'Name a country in South America', cont('South America'), 'Suriname', 'Brazil,Argentina')
    cc('c-namerica', 'Name a country in North America or the Caribbean', cont('North America'), 'Saint Kitts and Nevis', 'United States,Canada,Mexico')
    cc('c-ia', 'Name a country ending in -ia', [n for n in order if n.endswith('ia')], 'Mauritania', 'Australia,India,Russia,Austria,Saudi Arabia')
    for L, gem in (('S', 'Seychelles'), ('M', 'Malawi'), ('B', 'Burkina Faso'), ('C', 'Cape Verde')):
        cc('c-' + L.lower(), f'Name a country that starts with {L}', [n for n in order if n.startswith(L)], gem)
    cc('c-short', 'Name a country with 5 letters or fewer', [n for n in order if len(n.replace(' ', '')) <= 5], 'Benin', 'China,Japan,India,Italy,Spain,Egypt')
    cc('c-words', 'Name a country with more than one word in its name', [n for n in order if ' ' in n.removeprefix('The ')], 'Equatorial Guinea', 'United States,United Kingdom,South Africa,New Zealand,South Korea,North Korea')
    P = lambda s: [x.strip() for x in s.split(',')]
    def known(id, text, s, gem, top=''):
        miss = [n for n in P(s) if n not in C]
        if miss: sys.exit(f'{id}: unknown countries {miss}')
        cc(id, text, sorted(P(s), key=order.index), gem, top)
    known('c-island', 'Name a country that is an island or group of islands', 'United Kingdom,Japan,Australia,New Zealand,Ireland,Iceland,Cuba,Jamaica,Haiti,Dominican Republic,Indonesia,Philippines,Madagascar,Sri Lanka,Singapore,Taiwan,Malta,Cyprus,Bahrain,Maldives,Mauritius,Seychelles,Comoros,Cape Verde,São Tomé and Príncipe,The Bahamas,Barbados,Trinidad and Tobago,Grenada,Dominica,Saint Lucia,Saint Vincent and the Grenadines,Saint Kitts and Nevis,Antigua and Barbuda,Fiji,Samoa,Tonga,Tuvalu,Kiribati,Nauru,Palau,Vanuatu,Solomon Islands,Marshall Islands,Federated States of Micronesia,Papua New Guinea,East Timor,Brunei', 'Tuvalu', 'Japan,Australia,Cuba,Jamaica,Iceland,United Kingdom,Philippines')
    known('c-land', 'Name a country with no coastline', 'Switzerland,Austria,Hungary,Czech Republic,Slovakia,Luxembourg,Liechtenstein,Andorra,San Marino,Vatican City,Serbia,North Macedonia,Kosovo,Moldova,Belarus,Bolivia,Paraguay,Mongolia,Kazakhstan,Uzbekistan,Turkmenistan,Kyrgyzstan,Tajikistan,Afghanistan,Nepal,Bhutan,Laos,Armenia,Azerbaijan,Mali,Niger,Chad,Burkina Faso,Central African Republic,South Sudan,Ethiopia,Uganda,Rwanda,Burundi,Zambia,Zimbabwe,Malawi,Botswana,Lesotho,Eswatini', 'Liechtenstein', 'Switzerland,Austria,Mongolia,Nepal')
    known('c-spanish', 'Name a country where Spanish is an official language', 'Spain,Mexico,Guatemala,Honduras,El Salvador,Nicaragua,Costa Rica,Panama,Cuba,Dominican Republic,Colombia,Venezuela,Ecuador,Peru,Bolivia,Chile,Argentina,Paraguay,Uruguay,Equatorial Guinea', 'Equatorial Guinea', 'Mexico,Spain,Argentina')
    known('c-king', 'Name a country with a king, queen, sultan, emir or prince', 'United Kingdom,Canada,Australia,New Zealand,Jamaica,The Bahamas,Papua New Guinea,Belize,Grenada,Saint Lucia,Saint Vincent and the Grenadines,Saint Kitts and Nevis,Antigua and Barbuda,Solomon Islands,Tuvalu,Spain,Sweden,Norway,Denmark,Netherlands,Belgium,Luxembourg,Monaco,Liechtenstein,Andorra,Vatican City,Japan,Thailand,Cambodia,Malaysia,Brunei,Bhutan,Saudi Arabia,Jordan,Kuwait,Bahrain,Qatar,Oman,United Arab Emirates,Morocco,Lesotho,Eswatini,Tonga', 'Lesotho', 'United Kingdom,Spain,Saudi Arabia,Japan')
    caps = {}
    for r in data('capital'): caps.setdefault(r['l'], r)
    extra = {'Jerusalem': 'Asia', 'Tel Aviv': '', 'Taipei': 'Asia', 'Pristina': 'Europe', 'Ramallah': '', 'Sucre': 'South America', 'Copenhagen': 'Europe', 'Amsterdam': 'Europe', 'Dublin': 'Europe', 'Pretoria': 'Africa', 'Cape Town': 'Africa', 'Bloemfontein': 'Africa'}
    for n, x in extra.items():
        if x: caps.setdefault(n, {'l': n, 'n': fam(n), 'a': [], 'x': x})
    caps.pop('City of Brussels', None); caps.setdefault('Brussels', {'l': 'Brussels', 'n': fam('Brussels'), 'a': [], 'x': 'Europe'})
    cr = sorted(caps.values(), key=lambda r: -r['n']); cap = lambda f: [names(r) for r in cr if f(r)]
    ranked('capital', 'Name the capital city of any country', cap(lambda r: 1), 'Ouagadougou', 'Paris,London,Rome,Berlin,Madrid,Tokyo,Beijing,Moscow,Washington D.C.,Ottawa,Mexico City')
    ranked('cap-africa', 'Name a capital city in Africa', cap(lambda r: 'Africa' in r['x']), 'Antananarivo', 'Cairo,Nairobi,Cape Town')
    ranked('cap-europe', 'Name a capital city in Europe', cap(lambda r: 'Europe' in r['x']), 'Podgorica', 'Paris,London,Rome,Berlin,Madrid,Athens')
    ranked('cap-asia', 'Name a capital city in Asia', cap(lambda r: 'Asia' in r['x'] and r['l'] != 'Moscow'), 'Thimphu', 'Tokyo,Beijing,Seoul,Bangkok,New Delhi')
    ranked('cap-b', 'Name a capital city that starts with B', cap(lambda r: r['l'].startswith('B')), 'Bandar Seri Begawan')
    ST = 'California,Texas,Florida,New York,Alaska,Hawaii,Georgia,Ohio,Arizona,Colorado,Washington,Nevada,Michigan,Illinois,North Carolina,Virginia,Pennsylvania,Tennessee,New Jersey,Louisiana,Massachusetts,Alabama,South Carolina,Oregon,Utah,Maine,Kentucky,Indiana,Minnesota,Maryland,Oklahoma,New Mexico,Wisconsin,Missouri,Mississippi,Kansas,Montana,Idaho,Connecticut,Arkansas,Iowa,Vermont,Wyoming,West Virginia,New Hampshire,North Dakota,South Dakota,Nebraska,Rhode Island,Delaware'.split(',')
    ranked('state', 'Name a US state', [[s] for s in ST], 'Delaware')
    ranked('state-a', 'Name a US state that ends in A', [[s] for s in ST if s.endswith('a')], 'Nebraska')
    ranked('state-mn', 'Name a US state that starts with M or N', [[s] for s in ST if s[0] in 'MN'], 'New Hampshire')
    ranked('state-words', 'Name a US state with 6 letters or fewer', [[s] for s in ST if len(s) <= 6], 'Idaho')
    SC = 'Austin,Boston,Atlanta,Denver,Phoenix,Honolulu,Sacramento,Nashville,Columbus,Indianapolis,Salt Lake City,Albany,Richmond,Raleigh,Tallahassee,Baton Rouge,Oklahoma City,Little Rock,Juneau,Lansing,Springfield,Madison,Harrisburg,Trenton,Santa Fe,Montgomery,Jackson,Topeka,Des Moines,Lincoln,Boise,Hartford,Providence,Annapolis,Olympia,Salem,Saint Paul=St Paul,Charleston,Columbia,Concord,Augusta,Cheyenne,Bismarck,Helena,Carson City,Dover,Frankfort,Jefferson City,Pierre,Montpelier'
    ranked('statecap', 'Name a US state capital', [s.split('=') for s in SC.split(',')], 'Montpelier')
    town = r' (city|town|borough|metropolitan borough)$'
    ranked('uscity', 'Name a city in the USA', [names(r, town) for r in data('uscity')], 'Truth or Consequences', 'New York City,Los Angeles,Chicago,Miami,Houston,Dallas,Las Vegas,Atlanta,Boston,San Francisco,Orlando,Seattle')
    ranked('uktown', 'Name a city or town in the UK', [names(r, town) for r in data('ukcity') if r['l'] != 'Gibraltar'], 'Barton-upon-Humber', 'London,Manchester,Liverpool,Birmingham,Edinburgh,Leeds,Glasgow,Bristol,Cardiff,Oxford')
    big = data('bigcity')
    big += [r for r in cr if r['l'] not in {x['l'] for x in big}]
    big.sort(key=lambda r: -r['n'])
    us = {x['l']: x['n'] for x in reversed(data('uscity'))}
    ranked('bigcity', 'Name a big city outside the USA', [names(r) for r in big if us.get(r['l'], 0) < r['n']], 'Samarkand', 'London,Paris,Tokyo,Rome,Toronto,Beijing,Madrid,Berlin,Moscow,Hong Kong,Mexico City,Barcelona')
    ranked('city-s', 'Name a big city that starts with S', [names(r) for r in big if r['l'].startswith('S')], 'Surabaya', 'San Francisco,San Diego,Seattle,Sydney,Seoul,Shanghai,San Antonio')
    ranked('river', 'Name a river', [names(r, r' river$') for r in data('river')], 'Zambezi', 'Nile,Amazon,Mississippi,Thames,Ganges,Rio Grande,Colorado River,Danube')
    ranked('mountain', 'Name a mountain', [names(r, r'^(mount|mt) | (mountain|peak)$') for r in data('mountain')] + [['Mount Kilimanjaro', 'Kilimanjaro'], ['Mount Rushmore', 'Rushmore'], ['Denali', 'Mount McKinley']], 'Popocatépetl', 'Mount Everest,Mount Fuji,K2,Kilimanjaro,Mount Rushmore,Matterhorn,Denali')
    ranked('volcano', 'Name a volcano', [names(r, r'^mount | (volcano)$') for r in data('volcano')], 'Eyjafjallajökull', 'Mount Vesuvius,Mount St. Helens,Mauna Loa,Mount Fuji,Mount Etna,Krakatoa')
    ranked('lake', 'Name a lake', [names(r, r'^lake | lake$') for r in data('lake')], 'Lake Titicaca', 'Lake Michigan,Lake Superior,Lake Erie,Lake Huron,Lake Ontario,Lake Tahoe,Loch Ness')
    ranked('island', 'Name an island', [names(r, r' island$') for r in data('island')] + [['Hawaii', 'Big Island'], ['Australia'], ['Bora Bora'], ['Galapagos', 'Galapagos Islands'], ['Long Island'], ['Isle of Wight'], ['Alcatraz'], ['Coney Island'], ['Rhode Island']], 'Tristan da Cunha', 'Hawaii,Cuba,Jamaica,Puerto Rico,Bali,Madagascar,Iceland,Ireland,Australia')
    ranked('desert', 'Name a desert', [names(r, r' (desert|erg)$') for r in data('desert')] + [['Antarctica', 'Antarctic Desert'], ['Arctic']], 'Skeleton Coast', 'Sahara,Gobi,Mojave,Antarctica')
    ranked('sea', 'Name a sea, ocean, gulf or bay', [names(r, r' (sea|ocean|gulf|bay)$') for r in data('sea')] + [[f'{o} Ocean', o] for o in ('Atlantic', 'Pacific', 'Arctic', 'Southern')] + [['Gulf of Mexico', 'Gulf of America'], ['Hudson Bay'], ['Bay of Bengal'], ['Chesapeake Bay'], ['Gulf of Aden'], ['Bay of Fundy']], 'Sargasso Sea', 'Atlantic Ocean,Pacific Ocean,Indian Ocean,Arctic Ocean,Mediterranean Sea,Dead Sea,Red Sea,Black Sea')
    ranked('natpark', 'Name a US national park', [names(r, r' national park( and preserve)?$') for r in data('natpark')], 'Dry Tortugas', 'Yellowstone,Yosemite,Grand Canyon,Zion,Everglades')
    LG = 'English,Spanish,French,Chinese=Mandarin=Mandarin Chinese,German,Italian,Japanese,Korean,Russian,Portuguese,Arabic,Hindi,Latin,Greek,Dutch,Polish,Swedish,Hebrew,Turkish,Vietnamese,Thai,Irish=Irish Gaelic=Gaelic,Norwegian,Danish,Finnish,Cantonese,Tagalog=Filipino,Swahili,Ukrainian,Romanian,Hungarian,Czech,Welsh,Urdu,Punjabi,Bengali,Persian=Farsi,Indonesian,Icelandic,Croatian,Serbian,Albanian,Bulgarian,American Sign Language=ASL=Sign language,Hawaiian,Afrikaans,Scottish Gaelic,Yiddish,Tamil,Telugu,Gujarati,Marathi,Malay,Mongolian,Armenian,Georgian,Zulu,Haitian Creole=Creole,Esperanto,Lithuanian,Latvian,Estonian,Slovak,Slovenian=Slovene,Catalan,Basque,Somali,Amharic,Yoruba,Igbo,Hausa,Xhosa,Navajo,Cherokee,Nahuatl,Quechua,Maori,Samoan,Tongan,Fijian,Pashto,Kurdish,Nepali,Sinhala=Sinhalese,Burmese,Khmer,Lao,Tibetan,Kazakh,Uzbek,Azerbaijani=Azeri,Belarusian,Macedonian,Bosnian,Maltese,Luxembourgish,Galician,Breton,Cornish,Manx,Sanskrit,Aramaic,Old English,Klingon,Dothraki,Elvish=Quenya=Sindarin,Braille,Python,Malayalam,Kannada,Assamese,Sindhi,Kashmiri,Dhivehi,Tajik,Turkmen,Kyrgyz,Uyghur,Tatar,Bashkir,Chechen,Chuvash,Sami=Northern Sami,Faroese,Frisian=West Frisian,Occitan,Corsican,Sardinian,Sicilian,Neapolitan,Venetian,Romansh,Ladin,Friulian,Asturian,Scots,Javanese,Sundanese,Balinese,Cebuano,Ilocano,Hiligaynon,Hokkien,Hakka,Shanghainese,Wu,Zhuang,Hmong,Ainu,Okinawan,Manchu,Malagasy,Shona,Setswana=Tswana,Sesotho=Sotho,Swazi,Ndebele,Venda,Tsonga,Kinyarwanda,Kirundi,Luganda,Lingala,Kikongo,Wolof,Fula=Fulani,Bambara,Twi=Akan,Ewe,Ga,Oromo,Tigrinya,Berber=Tamazight,Kabyle,Coptic,Akkadian,Sumerian,Hittite,Old Norse,Gothic,Ancient Greek,Guarani,Aymara,Mapudungun,Mayan=Yucatec Maya,Kʼicheʼ=Kiche,Zapotec,Mixtec,Lakota,Dakota,Ojibwe,Cree,Mohawk,Choctaw,Hopi,Apache,Inuktitut,Greenlandic,Tok Pisin,Bislama,Chamorro,Tahitian,Marshallese,Papiamento,Jamaican Patois=Patois,Rapa Nui,Silbo Gomero,Toki Pona,Interlingua,Volapuk,Ido,Lojban,Na\'vi=Navi,Pirahã,Sentinelese,British Sign Language=BSL,Morse code'
    ranked('language', 'Name a language', [s.split('=') for s in LG.split(',')] + [names(r) for r in data('language')], 'Xhosa')
    CU = 'Dollar=US Dollar=United States Dollar,Euro,Pound=Pound sterling=British pound,Yen=Japanese yen,Peso=Mexican peso,Rupee=Indian rupee,Won=Korean won,Bitcoin=Crypto,Yuan=Renminbi,Ruble=Russian ruble=Rouble,Franc=Swiss franc,Lira=Turkish lira,Canadian dollar,Australian dollar,Real=Brazilian real,Krona=Swedish krona,Krone=Norwegian krone=Danish krone,Rand=South African rand,Baht=Thai baht,Dinar,Shekel,Ringgit,Rupiah,Dong=Vietnamese dong,Zloty=Polish zloty,Dirham,Riyal=Saudi riyal=Rial,Shilling=Kenyan shilling,Forint,Koruna=Czech koruna,Leu,Lev,Hryvnia,Naira,Cedi,Birr,Ethereum,Dogecoin,Robux,V-Bucks,Peseta,Drachma,Deutsche mark=Mark,Guilder,Colón,Córdoba,Quetzal,Lempira,Balboa,Sol,Boliviano,Guaraní,Bolívar,Gourde,Taka,Kyat,Kip,Riel,Tögrög=Tugrik,Tenge,Som,Somoni,Manat,Lari,Dram,Afghani,Rufiyaa,Ngultrum,Kwanza,Kwacha,Pula,Loti,Lilangeni,Metical,Ariary,Dalasi,Leone,Nakfa,Ouguiya,Pataca,Kina,Vatu,Paʻanga=Paanga,Tala,Denar,Lek,Convertible mark,Króna,Escudo,Punt,Markka,Denarius,Sestertius,Doubloon=Doubloons,Piece of eight,Ducat,Florin,Groat,Farthing,Guinea,Crown,Talent,Cowrie=Cowrie shells,Wampum,Rai stones=Rai,Galleon,Zimbabwean dollar,Continental,Confederate dollar,Shiba Inu,Litecoin,Tether,Rupee (Hyrule),Bells'
    ranked('currency', 'Name a currency, past or present', [s.split('=') for s in CU.split(',')] + [names(r) for r in data('currency')], 'Ngultrum')

def mixed():
    el = data('element')[:118]
    el = [names(r) for r in data('element') if not re.match(r'(un|bi|tri)[a-z]*(ium|on)$', r['l'].lower()) or r['l'].lower() in ('uranium',)]
    E = 'Hydrogen,Helium,Lithium,Beryllium,Boron,Carbon,Nitrogen,Oxygen,Fluorine,Neon,Sodium,Magnesium,Aluminum=Aluminium,Silicon,Phosphorus,Sulfur=Sulphur,Chlorine,Argon,Potassium,Calcium,Scandium,Titanium,Vanadium,Chromium,Manganese,Iron,Cobalt,Nickel,Copper,Zinc,Gallium,Germanium,Arsenic,Selenium,Bromine,Krypton,Rubidium,Strontium,Yttrium,Zirconium,Niobium,Molybdenum,Technetium,Ruthenium,Rhodium,Palladium,Silver,Cadmium,Indium,Tin,Antimony,Tellurium,Iodine,Xenon,Cesium=Caesium,Barium,Lanthanum,Cerium,Praseodymium,Neodymium,Promethium,Samarium,Europium,Gadolinium,Terbium,Dysprosium,Holmium,Erbium,Thulium,Ytterbium,Lutetium,Hafnium,Tantalum,Tungsten=Wolfram,Rhenium,Osmium,Iridium,Platinum,Gold,Mercury,Thallium,Lead,Bismuth,Polonium,Astatine,Radon,Francium,Radium,Actinium,Thorium,Protactinium,Uranium,Neptunium,Plutonium,Americium,Curium,Berkelium,Californium,Einsteinium,Fermium,Mendelevium,Nobelium,Lawrencium,Rutherfordium,Dubnium,Seaborgium,Bohrium,Hassium,Meitnerium,Darmstadtium,Roentgenium,Copernicium,Nihonium,Flerovium,Moscovium,Livermorium,Tennessine,Oganesson'.split(',')
    assert len(E) == 118
    pop = {norm(n): r['n'] for r in data('element') for n in [r['l']]}
    es = sorted((e.split('=') for e in E), key=lambda e: -max(pop.get(norm(x), 0) for x in e))
    ranked('element', 'Name a chemical element', es, 'Praseodymium', 'Oxygen,Hydrogen,Helium,Carbon,Gold,Iron,Silver,Nitrogen,Copper,Sodium,Neon')
    ranked('element-ium', 'Name a chemical element ending in -ium', [e for e in es if e[0].endswith('ium')], 'Ytterbium', 'Helium,Lithium,Sodium,Calcium,Potassium,Uranium')
    ranked('element-short', 'Name a chemical element with 6 letters or fewer', [e for e in es if len(e[0]) <= 6], 'Erbium' if any(e[0] == 'Erbium' for e in es) else 'Radon', 'Oxygen,Helium,Carbon,Gold,Iron,Silver,Copper')
    ranked('moon', 'Name a moon of any planet', [names(r) for r in data('moon') if not r['l'].startswith('S/')], 'Pan', 'Moon,Europa,Titan')
    mega = re.compile(r'^(Mega|Gigantamax|Primal|Alolan|Galarian|Hisuian|Paldean|Shiny|Shadow) |^(White|Black) Kyurem')
    ranked('pokemon', 'Name a Pokémon', [names(r) for r in data('pokemon') if not mega.search(r['l'])], 'Dunsparce', 'Pikachu,Charizard,Charmander,Bulbasaur,Squirtle,Eevee,Mewtwo,Jigglypuff,Snorlax,Gengar,Mew')
    ranked('programming', 'Name a programming language', [names(r, r' (programming )?language$') for r in data('programming')] + [['Scratch'], ['HTML'], ['CSS'], ['Assembly']], 'Brainfuck', 'Python,JavaScript,Java,C++,C,HTML,Scratch,C#')
    ranked('airline', 'Name an airline', [names(r, r' (airlines|airways|air lines|air)$') for r in data('airline')], 'Pan Am', 'Delta Air Lines,American Airlines,United Airlines,Southwest Airlines,Spirit Airlines,JetBlue,Emirates,British Airways,Ryanair')
    FT = 'Titanic,Avatar,Frozen,The Lion King,Shrek,Toy Story,Jaws,Star Wars,Avengers: Endgame,Barbie,Jurassic Park,The Godfather'
    FX = [[x, *a.split('=')] for x, a in (('Avengers: Endgame', 'Endgame=The Avengers=Avengers'), ('Star Wars', 'A New Hope'), ('Barbie', 'Barbie movie'), ('Shrek', 'Shrek 1'), ('Jaws', 'Jaws movie'), ('Cars', ''), ('Minions', 'Despicable Me'), ('Home Alone', ''), ('Elf', ''), ('Mean Girls', ''), ('Clueless', ''), ('Superbad', ''), ('Step Brothers', ''), ('Dodgeball', ''), ('Ghostbusters', ''), ('Top Gun', 'Top Gun Maverick'), ('Rocky', ''), ('Creed', ''), ('Holes', ''), ('The Sandlot', ''), ('Space Jam', ''), ('The Goonies', ''), ('Napoleon Dynamite', ''), ('Wicked', ''), ('The Super Mario Bros. Movie', 'Mario=Super Mario Bros Movie'), ('A Minecraft Movie', 'Minecraft'), ('Oppenheimer', ''), ('Kpop Demon Hunters', ''), ('Harry Potter and the Goblet of Fire', 'Goblet of Fire'), ('Harry Potter and the Chamber of Secrets', 'Chamber of Secrets'), ('Harry Potter', "Harry Potter and the Sorcerer's Stone"), ('Smile', ''), ('Five Nights at Freddys', 'FNAF'), ('The Conjuring', ''), ('It', ''), ('Us', ''), ('Get Out', ''), ('Nope', ''), ('Hereditary', ''), ('Coraline', ''), ('Matilda', ''), ('Hook', ''), ('Big', ''), ('Splash', ''), ('Speed', ''), ('Airplane!', ''), ('Sharknado', ''), ('The Room', ''))]
    both = lambda set_, suffix='': [f for _, f in sorted([(r['n'], names(r, suffix)) for r in data(set_)] + [(n, f) for n, f in more(set_) if n > 1], key=lambda x: -x[0])]
    fr = both('film', r'^.*?: ') + [[y for y in x if y] for x in FX]
    ranked('film', 'Name a movie', fr, 'Sharknado', FT)
    ranked('film-one', 'Name a movie with a one-word title', [r for r in fr if ' ' not in r[0]], 'Koyaanisqatsi', 'Titanic,Avatar,Frozen,Shrek,Jaws,Cars,Barbie,Inception')
    ranked('film-the', 'Name a movie that starts with "The"', [r for r in fr if r[0].startswith('The ')], 'The Room', 'The Lion King,The Godfather,The Matrix,The Conjuring')
    tv = both('tv') + [[x] for x in "Grey's Anatomy,Euphoria,Outer Banks,Gilmore Girls,The Vampire Diaries,Riverdale,Cobra Kai,Wednesday,Bridgerton,The Bachelor,Love Island,Survivor,American Idol,Jeopardy!,Wheel of Fortune,The Voice,Impractical Jokers,Full House,iCarly,Victorious,Drake & Josh,Good Luck Charlie,Shameless,Suits,The Summer I Turned Pretty,Heartstopper,Arcane,Severance,The Last of Us,Peaky Blinders,Bluey,Law & Order,Criminal Minds,NCIS,CSI,Yellowstone,The Bear,Succession,Ted Lasso,MythBusters,Shark Tank,Hell's Kitchen,MasterChef,The Great British Bake Off,Bake Off,Top Gear,Blue Peter,EastEnders,Coronation Street,Emmerdale,Hollyoaks,Neighbours,Antiques Roadshow,Ow My Balls,Storage Wars,Pawn Stars,Ice Road Truckers,Deadliest Catch,Dance Moms,Toddlers & Tiaras,Keeping Up with the Kardashians,Jersey Shore,The Real Housewives,Big Brother,The Amazing Race,Wipeout,American Ninja Warrior,Total Drama,Catfish".split(',') if x != 'Ow My Balls']
    ranked('tv', 'Name a TV show', tv, 'Twin Peaks', "Friends,The Office,Stranger Things,Breaking Bad,Game of Thrones,The Simpsons,SpongeBob SquarePants,Squid Game,The Walking Dead,Grey's Anatomy")
    ranked('tv-one', 'Name a TV show with a one-word title', [r for r in tv if ' ' not in r[0]], 'Firefly', 'Friends,Euphoria,Survivor,Wednesday,Bluey')
    an = [names(r) for r in data('anime')] + [[x] for x in "Naruto,One Piece,Demon Slayer,Attack on Titan,My Hero Academia,Jujutsu Kaisen,Death Note,Dragon Ball,Hunter x Hunter,Bleach,One-Punch Man,Haikyu!!,Tokyo Ghoul,Fullmetal Alchemist,Sailor Moon,Spy x Family,Chainsaw Man,Blue Lock,Black Clover,Fairy Tail,JoJo's Bizarre Adventure,Mob Psycho 100,Vinland Saga,Steins;Gate,Code Geass,Assassination Classroom,Solo Leveling,Frieren,Dandadan,Oshi no Ko,Kaiju No. 8,Kill la Kill,Soul Eater,Inuyasha,Yu-Gi-Oh!,Beyblade,Your Lie in April,Toradora!,Horimiya,Fruits Basket,Ouran High School Host Club,Monster,Samurai Champloo,Trigun,Hellsing,Berserk,Gintama,Dr. Stone,The Promised Neverland,Mushoku Tensei,Re:Zero,Konosuba,Overlord,No Game No Life,Food Wars!,Baki,Kengan Ashura,Hajime no Ippo,Slam Dunk,Astro Boy,Speed Racer,Doraemon,Crayon Shin-chan,Detective Conan,Lupin the Third,Gundam,Spirited Away,My Neighbor Totoro,Princess Mononoke,Howl's Moving Castle,Kiki's Delivery Service,Ponyo,Your Name,Akira,Ghost in the Shell,Perfect Blue,Paprika,Boku no Pico,Pop Team Epic,Nichijou,Azumanga Daioh,Lucky Star,K-On!".split(',')]
    ranked('anime', 'Name an anime', an, 'Serial Experiments Lain', 'Naruto,One Piece,Demon Slayer,Attack on Titan,My Hero Academia,Jujutsu Kaisen,Dragon Ball Z,Pokémon,Death Note')
    last = lambda r: [*names(r), r['l'].split()[-1]] if ' ' in r['l'] else names(r)
    def people(id, text, set_, gem, top, more='', drop=''):
        d = [r for r in data(set_) if r['l'] not in drop.split(',')]
        ranked(id, text, [last(r) for r in d] + [[m, m.split()[-1]] for m in more.split(',') if m], gem, top)
    people('author', 'Name an author or poet', 'author', 'Beatrix Potter', 'William Shakespeare,J. K. Rowling,Stephen King,Dr. Seuss,Edgar Allan Poe,Charles Dickens,Mark Twain,Ernest Hemingway,Jane Austen,Roald Dahl', 'Rick Riordan,Jeff Kinney,Suzanne Collins,Dav Pilkey,Colleen Hoover,John Green,Beatrix Potter,Judy Blume,Beverly Cleary,Shel Silverstein,Eric Carle,R. L. Stine,Sarah J. Maas,Rebecca Yarros,James Patterson,Nicholas Sparks,Gary Paulsen,Louis Sachar,Lois Lowry,S. E. Hinton,Harper Lee,Lemony Snicket,Cressida Cowell,Jacqueline Wilson,David Walliams,Julia Donaldson,Enid Blyton,Emily Dickinson,Robert Frost,Maya Angelou,Langston Hughes,Sylvia Plath,Toni Morrison,Brandon Sanderson,Rainbow Rowell,Jason Reynolds,Angie Thomas,Kwame Alexander,Raina Telgemeier,Rupi Kaur', 'Donald Trump')
    people('painter', 'Name an artist (painter, sculptor or illustrator)', 'painter', 'Artemisia Gentileschi', 'Leonardo da Vinci,Vincent van Gogh,Pablo Picasso,Michelangelo,Claude Monet,Andy Warhol,Bob Ross,Frida Kahlo,Salvador Dalí', "Bob Ross,Banksy,Keith Haring,Jean-Michel Basquiat,Georgia O'Keeffe,Yayoi Kusama,Jackson Pollock,Mark Rothko,Damien Hirst,Tracey Emin,David Hockney,Artemisia Gentileschi,Auguste Rodin,Donatello,Roy Lichtenstein,Norman Rockwell,M. C. Escher,Hokusai,Edward Hopper,Grant Wood,Mary Cassatt,Louise Bourgeois,Jeff Koons,Kaws,Takashi Murakami,Thomas Kinkade,L. S. Lowry,Beatrix Potter,Grandma Moses,Hilma af Klint,Berthe Morisot,Piet Mondrian,Kara Walker,Ai Weiwei,Marina Abramović,Marcel Duchamp", 'George W. Bush,Tony Bennett,Winston Churchill')
    people('philosopher', 'Name a philosopher or great thinker', 'philosopher', 'Diogenes', 'Socrates,Plato,Aristotle,Karl Marx,Confucius,Friedrich Nietzsche', 'Diogenes,Alan Watts,Slavoj Zizek,Daniel Dennett')
    people('footballer', 'Name a soccer star', 'footballer', 'Lev Yashin', 'Lionel Messi,Cristiano Ronaldo,Neymar,Kylian Mbappé,Pelé,David Beckham,Diego Maradona,Erling Haaland,Lamine Yamal', 'Lamine Yamal,Erling Haaland,Jude Bellingham,Vinícius Júnior,Bukayo Saka,Cole Palmer,Christian Pulisic,Alex Morgan,Megan Rapinoe,Mia Hamm,Trinity Rodman,Marta,Lucy Bronze,Leah Williamson,Aitana Bonmatí,Alexia Putellas,Sam Kerr,Tim Howard,Landon Donovan,Clint Dempsey,Abby Wambach,Hope Solo,Carli Lloyd,Sophia Smith,Lev Yashin', 'Niels Bohr,Albert Camus,Sean Connery')
    people('tennis', 'Name a tennis star', 'tennis', 'Goran Ivanišević', 'Serena Williams,Roger Federer,Rafael Nadal,Novak Djokovic,Venus Williams,Naomi Osaka,Coco Gauff,Carlos Alcaraz', 'Goran Ivanišević', 'George VI')
    ranked('club', 'Name a soccer club', [names(r, r' (f\.?c\.?|c\.?f\.?|a\.?f\.?c\.?|sk|fc|club de fútbol)$') for r in data('club')] + [[x] for x in 'Inter Miami,LA Galaxy,LAFC,Seattle Sounders,Atlanta United,New York City FC,Wrexham,Gotham FC,Portland Timbers,Angel City,AFC Richmond'.split(',')], 'Wrexham', 'Real Madrid,Barcelona,Manchester United,Manchester City,Liverpool,Arsenal,Chelsea,Bayern Munich,Paris Saint-Germain,Inter Miami')
    TF = 'Times New Roman=Times,Arial,Comic Sans=Comic Sans MS,Calibri,Helvetica,Wingdings,Roboto,Cambria,Georgia,Courier=Courier New,Verdana,Papyrus,Impact,Century Gothic,Futura,Garamond,Lobster,Open Sans,Montserrat,Trebuchet=Trebuchet MS,Tahoma,Lato,Poppins,Aptos,Bebas Neue,Oswald,Pacifico,Playfair Display,Raleway,Inter,Brush Script,Curlz=Curlz MT,Jokerman,Chiller,Old English=Old English Text,Bodoni,Didot,Baskerville,Gill Sans,Franklin Gothic,Rockwell,Copperplate,Segoe UI=Segoe,San Francisco,Consolas,Monaco,Menlo,Lucida=Lucida Sans=Lucida Handwriting,Candara,Constantia,Corbel,Palatino=Palatino Linotype,Bookman=Bookman Old Style,Avenir,Proxima Nova,Gotham,Avant Garde,Optima,Univers,Akzidenz-Grotesk,Frutiger,Myriad=Myriad Pro,Minion,Caslon,Cooper Black,Hobo,Dancing Script,Caveat,Permanent Marker,Webdings,Zapfino,Zapf Dingbats,Noto=Noto Sans,Ubuntu,Fira Code=Fira Sans,Source Code Pro=Source Sans Pro,DejaVu,Liberation,OpenDyslexic,Clarendon,Sabon,Bembo,Centaur,Perpetua,Trajan,Interstate,DIN,Highway Gothic,Clearview,Johnston,Fraktur,Blackletter,Snell Roundhand,Edwardian Script,Vivaldi,Mistral,Ravie,Stencil,Broadway,Bauhaus=Bauhaus 93,Haettenschweiler,Algerian,Minecraft,Disney=Waltograph'
    ranked('typeface', 'Name a font', [s.split('=') for s in TF.split(',')] + [names(r) for r in data('typeface')], 'Akzidenz-Grotesk')
    ranked('catbreed', 'Name a cat breed', [names(r, r' cat$') for r in data('catbreed')] + [[x] for x in 'Tabby,Calico,Tuxedo,Tortoiseshell=Tortie,Domestic Shorthair,Orange cat,Black cat,Bobcat'.split(',')], 'Devon Rex', 'Siamese,Persian,Maine Coon,Sphynx,Tabby,Ragdoll,Bengal')
    ranked('horsebreed', 'Name a horse or pony breed', [names(r, r' (horse|pony)$') for r in data('horsebreed')] + [['Pony'], ['Paint', 'American Paint'], ['Palomino'], ['Miniature horse', 'Mini'], ['Draft horse']], 'Akhal-Teke', 'Mustang,Arabian,Clydesdale,Thoroughbred,Appaloosa,Shetland pony,Quarter Horse')
    ranked('primate', 'Name a kind of monkey, ape or other primate', [names(r) for r in data('primate')] + [['Spider monkey'], ['Howler monkey'], ['Capuchin', 'Capuchin monkey'], ['Squirrel monkey'], ['Proboscis monkey'], ['Snow monkey', 'Japanese macaque'], ['Human', 'Humans', 'Me', 'You', 'Person']], 'Aye-aye', 'Gorilla,Chimpanzee,Orangutan,Baboon,Human,Lemur,Spider monkey')

def words():
    freq = {}
    for line in (CACHE / 'counts.txt').read_text().splitlines():
        w, n = line.split('\t'); freq[w] = int(n)
    W = sorted((w for w in (CACHE / 'enable.txt').read_text().split() if len(w) > 1), key=lambda w: -freq.get(w, 0))
    old = set(W); newer = sorted(set(json.loads((CACHE / 'more/lemmas.json').read_text())) - old, key=lambda w: -freq.get(w, 0))
    def w(id, text, test, gem):
        rows = [[x] for x in W if test(x)]
        assert [gem] in rows, f'{id}: gem {gem} fails its own rule'
        ranked(id, text, rows, gem)
        p = PROMPTS[-1]; high = min(freq.get(norm(r[1]), 0) for r in p.rows if r[0] in 'BG')
        for x in newer:
            if test(x): p.add('G' if freq.get(x, 0) > high * 4 else 'M', [x])
    ends = lambda e: lambda x: x.endswith(e) and x != e
    starts = lambda e: lambda x: x.startswith(e) and x != e
    for e, gem in (('ology', 'zymology'), ('ism', 'solipsism'), ('ium', 'vivarium'), ('que', 'arabesque'), ('oo', 'didgeridoo'), ('ough', 'chough'), ('ful', 'mirthful'), ('less', 'feckless'), ('cide', 'regicide'), ('cracy', 'gerontocracy'), ('dom', 'fiefdom'), ('ship', 'one-upmanship'), ('ette', 'marionette'), ('ight', 'eyebright'), ('tion', 'defenestration'), ('ist', 'contortionist')):
        if e == 'ship': gem = 'horsemanship'
        w('w-' + e, f'Name a word ending in -{e.upper()}', ends(e), gem)
    for e, gem in (('q', 'quagmire'), ('x', 'xylography'), ('z', 'zeppelin'), ('kn', 'knell'), ('ps', 'psaltery'), ('under', 'underdog'), ('fire', 'firebrand'), ('back', 'backgammon')):
        w('w-' + e + '-', f'Name a word that starts with {e.upper()}', starts(e), gem)
    w('w-zz', 'Name a word with ZZ in it', lambda x: 'zz' in x, 'mezzanine')
    w('w-uu', 'Name a word with UU or AA in it', lambda x: 'uu' in x or 'aa' in x, 'muumuu')
    w('w-kk', 'Name a word with KK or VV in it', lambda x: 'kk' in x or 'vv' in x, 'chukker')
    w('w-novowel', 'Name a word with no A, E, I, O or U', lambda x: not re.search('[aeiou]', x), 'syzygy')
    w('w-pal', 'Name a word that reads the same backwards', lambda x: len(x) > 2 and x == x[::-1], 'deified')
    w('w-3x', 'Name a three-letter word with an X, Z or Q', lambda x: len(x) == 3 and re.search('[xzq]', x), 'zax')
    w('w-j5', 'Name a five-letter word that starts with J', lambda x: len(x) == 5 and x[0] == 'j', 'jaunt')
    w('w-u', 'Name a word that ends in U', lambda x: x[-1] == 'u' and len(x) > 2, 'caribou')
    w('w-cat', 'Name a word with CAT hiding inside it', lambda x: 'cat' in x and not x.startswith('cat') and not re.search('(cation|cated|cate|cates|cating|cator|cators|cations|cative)$', x) or x in ('concatenate',), 'concatenate')
    w('w-ham', 'Name a word with HAM hiding inside it', lambda x: 'ham' in x and x != 'ham', 'shambles')
    w('w-ass', 'Name a word with ASS hiding inside it', lambda x: 'ass' in x and x != 'ass', 'cassowary')
    w('w-long', 'Name a word with 12 or more letters that starts with S', lambda x: x[0] == 's' and len(x) >= 12, 'somnambulist')

if __name__ == '__main__':
    hand(); places = True; geo(); places = False; mixed(); words()
    bad = []
    ids = [p.id for p in PROMPTS]
    if len(ids) != len(set(ids)): bad.append('repeated ids: ' + str({i for i in ids if ids.count(i) > 1}))
    for p in PROMPTS:
        c = {t: sum(r[0] == t for r in p.rows) for t in TIERS}
        if '--report' in sys.argv: print(p.id, len(p.rows), c)
        if c['D'] != 1: bad.append(f'{p.id}: {c["D"]} one-in-a-Drillion answers')
        if len(p.rows) < 11 or c['T'] < 2: bad.append(f'{p.id}: too few answers {c}')
        if re.search(r'\b(game|play)', p.text, re.I): bad.append(f'{p.id}: wording')
    for p in PROMPTS:
        if p.id in SURNAMES:  # "Messi" is enough: it means the best known one
            for t in 'DTBGM':
                for r in p.rows:
                    k = norm(r[1]).split(' ')[-1]
                    if r[0] == t and ' ' in r[1] and len(k) > 2 and k not in p.seen and not SLURS.search(k): p.seen[k] = r[1]; r[2].append(k)
    show = lambda p, t: '|'.join('='.join([r[1].replace('|', ' ').replace('=', ' '), *r[2]]) for r in p.rows if r[0] == t)
    print(len(PROMPTS), 'prompts,', sum(len(p.rows) for p in PROMPTS), 'answers,', sum(len(r[2]) for p in PROMPTS for r in p.rows), 'other names')
    if bad: sys.exit('PROBLEMS\n ' + '\n '.join(bad))
    J = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
    (OUT.parent / 'lists').mkdir(parents=True, exist_ok=True)
    OUT.write_text('window.DRILLION_LISTS={};window.DRILLION_DATA=' + J([{'id': p.id, 'q': p.text, 'd': next(r[1] for r in p.rows if r[0] == 'D')} for p in PROMPTS]) + ';\n')
    size = 0
    for p in PROMPTS:
        f = OUT.parent / f'lists/{p.id}.js'
        f.write_text(f'DRILLION_LISTS[{J(p.id)}]=' + J({t: show(p, t) for t in TIERS if show(p, t)}) + ';\n'); size += f.stat().st_size
    print(OUT.parent, size // 1024, 'KB of lists')
