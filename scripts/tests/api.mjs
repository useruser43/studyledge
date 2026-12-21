// API tests for the Break Room stats Worker (worker/index.ts).
// Run against a local Worker with a fresh local database:
//   rm -rf .wrangler/state && npm run build
//   npx wrangler dev --local --port 8787 --var DEV:1 --var SHARED:off --var ADMIN_KEY_SHA256:$(printf testkey | sha256sum | cut -d' ' -f1) &
//   node scripts/tests/api.mjs
const B = process.env.API_BASE ?? 'http://localhost:8787';
const ORIGIN = 'http://localhost:8787';
const KEY = process.env.ADMIN_KEY ?? 'testkey';
const SLUG = 'bloxorz';
const SLUG2 = 'qwop';

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`);
  if (!cond) failed++;
};
// Each test browser name gets its own network address unless one is given,
// so separate test visitors look like separate people.
const ips = new Map();
const ipFor = (ua) => { if (!ips.has(ua)) ips.set(ua, `10.0.${Math.floor(ips.size / 250)}.${(ips.size % 250) + 1}`); return ips.get(ua); };
const post = (path, body, { origin = ORIGIN, ua = 'test-ua-1', ip, type = 'application/json', raw } = {}) =>
  fetch(B + path, {
    method: 'POST',
    headers: { 'Content-Type': type, Origin: origin, 'User-Agent': ua, 'CF-Connecting-IP': ip ?? ipFor(ua) },
    body: raw ?? JSON.stringify(body),
  });
const admin = (path, init = {}, key = KEY) =>
  fetch(B + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } });

// t-empty: no data yet → empty week, 200.
{
  const r = await fetch(B + '/api/t');
  const j = await r.json().catch(() => null);
  ok('t-empty', r.status === 200 && Array.isArray(j?.week) && j.week.length === 0, `${r.status} ${JSON.stringify(j)}`);
}
// o-bad-origin
{
  const r = await post('/api/o', { s: SLUG }, { origin: 'https://evil.example' });
  ok('o-bad-origin', r.status === 403, String(r.status));
}
// o-bad-slug
{
  const r = await post('/api/o', { s: 'nope' });
  ok('o-bad-slug', r.status === 400, String(r.status));
}
// o-ok: two opens in the same hour from one visitor count once.
{
  const a = await post('/api/o', { s: SLUG });
  const b = await post('/api/o', { s: SLUG });
  const t = await (await fetch(B + '/api/t')).json();
  const jb = await b.json();
  ok('o-ok', a.status === 200 && b.status === 200 && t.total?.[SLUG] === 1 && t.week?.[0]?.[0] === SLUG, JSON.stringify(t));
  ok('o-total', jb.total === 1, JSON.stringify(jb));
}
// t-now: different people who opened a title in the last 4 hours, most first.
{
  await post('/api/o', { s: SLUG2 }, { ua: 'test-ua-now-a' });
  await post('/api/o', { s: SLUG2 }, { ua: 'test-ua-now-b' });
  const t = await (await fetch(B + '/api/t')).json();
  ok('t-now', Array.isArray(t.now) && t.now[0]?.[0] === SLUG2 && t.now[0]?.[1] === 2 && t.now.some(([s, n]) => s === SLUG && n === 1), JSON.stringify(t.now));
}
// r-ok / r-dup: second report the same day from the same visitor is a duplicate.
{
  const a = await post('/api/r', { s: SLUG, n: 'black screen' });
  const ja = await a.json();
  const b = await post('/api/r', { s: SLUG, n: 'again' });
  const jb = await b.json();
  ok('r-ok', a.status === 200 && ja.ok === true && !ja.dup, JSON.stringify(ja));
  ok('r-dup', b.status === 200 && jb.dup === true, JSON.stringify(jb));
}
// r-html: notes are stored as plain text, returned unchanged.
{
  await post('/api/r', { s: SLUG2, n: '<b>x</b>' }, { ua: 'html-ua' });
  const x = await (await admin('/api/x')).json();
  const rep = x.reports?.find((r) => r.slug === SLUG2);
  ok('r-html', rep?.notes?.includes('<b>x</b>'), JSON.stringify(rep));
}
// r-long: notes are cut to 200 characters.
{
  await post('/api/r', { s: SLUG2, n: 'a'.repeat(300) }, { ua: 'long-ua' });
  const x = await (await admin('/api/x')).json();
  const rep = x.reports?.find((r) => r.slug === SLUG2);
  ok('r-long', rep?.notes?.some((n) => n.length === 200) && !rep.notes.some((n) => n.length > 200), JSON.stringify(rep?.notes?.map((n) => n.length)));
}
// x-auth
{
  const none = await fetch(B + '/api/x');
  const wrong = await admin('/api/x', {}, 'wrong');
  ok('x-auth', none.status === 401 && wrong.status === 401, `${none.status} ${wrong.status}`);
}
// broken: 3 different reporters → listed as broken.
{
  await post('/api/r', { s: SLUG }, { ua: 'ua-2' });
  await post('/api/r', { s: SLUG }, { ua: 'ua-3' });
  const x = await (await admin('/api/x')).json();
  const rep = x.reports?.find((r) => r.slug === SLUG);
  ok('broken', x.broken?.includes(SLUG) && rep?.reporters === 3 && !x.broken.includes(SLUG2), JSON.stringify({ broken: x.broken, rep }));
  ok('x-shape', typeof x.opens?.week === 'number' && typeof x.opens?.prevWeek === 'number' && x.opens?.bySlug?.[SLUG]?.total === 1 && Array.isArray(x.unopened30), JSON.stringify(x.opens));
}
// resolve: handled reports drop out.
{
  const r = await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ s: SLUG, action: 'fixed' }) });
  const j = await r.json();
  const x = await (await admin('/api/x')).json();
  ok('resolve', r.status === 200 && j.resolved === 3 && !x.reports.some((p) => p.slug === SLUG) && !x.broken.includes(SLUG), JSON.stringify(j));
  const bad = await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ s: SLUG, action: 'nuke' }) });
  ok('resolve-bad-action', bad.status === 400, String(bad.status));
}
// big-body, non-json
{
  const big = await post('/api/r', null, { raw: JSON.stringify({ s: SLUG, n: 'x'.repeat(2048) }) });
  ok('big-body', big.status === 413, String(big.status));
  const nj = await post('/api/o', null, { type: 'text/plain', raw: `{"s":"${SLUG}"}` });
  ok('non-json', nj.status === 415, String(nj.status));
}
// Unknown API path and wrong method.
{
  const r = await fetch(B + '/api/zzz');
  const m = await fetch(B + '/api/o');
  ok('unknown-404', r.status === 404 && m.status === 405, `${r.status} ${m.status}`);
}
// Static site still served by assets.
{
  const r = await fetch(B + '/');
  ok('static-home', r.status === 200 && (await r.text()).includes('StudyLedge'), String(r.status));
}

// One machine pretending to be many people (a new browser name each time).
// Reports: one network can't mark a title broken on its own.
{
  for (const ua of ['fake-r1', 'fake-r2', 'fake-r3', 'fake-r4']) await post('/api/r', { s: 'slope' }, { ua, ip: '10.66.0.1' });
  const x = await (await admin('/api/x')).json();
  ok('one-network-not-broken', !x.broken.includes('slope'), JSON.stringify(x.broken));
}
// Opens: one network is capped per hour, so it can't flood the counts.
{
  for (let i = 0; i < 70; i++) await post('/api/o', { s: 'cubefield' }, { ua: 'fake-o' + i, ip: '10.66.0.2' });
  const t = await (await fetch(B + '/api/t?' + Math.random())).json();
  ok('one-network-open-cap', (t.total?.cubefield ?? 0) <= 60 && (t.total?.cubefield ?? 0) > 0, String(t.total?.cubefield));
}

// Title requests (POST /api/q): stored for the owner only, grouped by name.
{
  const bad = await post('/api/q', { t: 'Poly Track' }, { origin: 'https://evil.example' });
  ok('q-bad-origin', bad.status === 403, String(bad.status));
  const empty = await post('/api/q', { t: '  ' });
  ok('q-empty', empty.status === 400, String(empty.status));
  const long = await post('/api/q', { t: 'x'.repeat(81) });
  ok('q-too-long', long.status === 400, String(long.status));
  const a = await post('/api/q', { t: 'Poly Track' }, { ua: 'q-a' });
  const a2 = await post('/api/q', { t: 'poly  track!' }, { ua: 'q-a' });
  const b = await post('/api/q', { t: 'polytrack' }, { ua: 'q-b' });
  const c = await post('/api/q', { t: 'Poly Track', n: 'the 2024 one' }, { ua: 'q-c' });
  const ja2 = await a2.json();
  ok('q-ok', a.status === 200 && b.status === 200 && c.status === 200, `${a.status} ${b.status} ${c.status}`);
  ok('q-dup', ja2.dup === true, JSON.stringify(ja2));
  const x = await (await admin('/api/x')).json();
  const row = x.requests?.find((r) => r.key === 'polytrack');
  ok('q-grouped', row?.people === 3 && row.names.includes('Poly Track') && row.notes.includes('the 2024 one'), JSON.stringify(x.requests));
  const pub = await (await fetch(B + '/api/t?' + Math.random())).text();
  ok('q-not-public', !pub.includes('Poly'), pub.slice(0, 200));
}
// Requests: one network is capped per day.
{
  for (let i = 0; i < 15; i++) await post('/api/q', { t: 'spam title ' + i }, { ua: 'q-spam' + i, ip: '10.66.0.3' });
  const x = await (await admin('/api/x')).json();
  const spam = (x.requests ?? []).filter((r) => r.key.startsWith('spamtitle')).length;
  ok('q-network-cap', spam === 5, String(spam));
}
// Resolving a request removes it from the list.
{
  const r = await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ q: 'polytrack', action: 'added' }) });
  const j = await r.json();
  const x = await (await admin('/api/x')).json();
  ok('q-resolve', r.status === 200 && j.resolved === 3 && !x.requests.some((p) => p.key === 'polytrack'), JSON.stringify(j));
  const bad = await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ q: 'x', action: 'fixed' }) });
  ok('q-resolve-bad-action', bad.status === 400, String(bad.status));
}

// Live counter (POST /api/h): people with a page open in the last 5 minutes.
{
  const bad = await post('/api/h', {}, { origin: 'https://evil.example' });
  ok('h-bad-origin', bad.status === 403, String(bad.status));
  const a = await (await post('/api/h', {}, { ua: 'live-a' })).json();
  const a2 = await (await post('/api/h', {}, { ua: 'live-a' })).json();
  const b = await (await post('/api/h', {}, { ua: 'live-b' })).json();
  ok('h-count', a.ok && a2.live === a.live && b.live === a.live + 1, `${a.live} ${a2.live} ${b.live}`);
  const before = b.live;
  let last;
  for (let i = 0; i < 40; i++) last = await (await post('/api/h', {}, { ua: 'live-fake' + i, ip: '10.66.0.9' })).json();
  ok('h-network-cap', last.live - before === 20, String(last.live - before));
}

// d: Drillion's daily score comparison and missed answers.
{
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const send = async (v, ua, more = {}, opt = {}) => { const r = await post('/api/d', { d: day, v, ...more }, { ua, ...opt }); return { status: r.status, ...(await r.json()) }; };
  ok('d-bad-origin', (await post('/api/d', { d: day, v: 100 }, { origin: 'https://evil.example' })).status === 403);
  ok('d-bad-score', (await send(705, 'd-x')).status === 400 && (await send(101, 'd-x')).status === 400 && (await send('100', 'd-x')).status === 400);
  ok('d-bad-day', (await post('/api/d', { d: '2020-01-01', v: 100 }, { ua: 'd-x' })).status === 400);
  ok('d-few-people', (await send(300, 'd-me')).beat === null);
  for (let i = 0; i < 19; i++) await send(i < 15 ? 100 : 500, 'd-' + i);
  ok('d-beat', (await send(300, 'd-me', { again: true })).beat === 79, JSON.stringify(await send(300, 'd-me', { again: true })));
  await send(700, 'd-me');
  ok('d-top-is-100', (await send(700, 'd-look', { again: true })).beat === 100);
  ok('d-second-score-ignored', (await send(300, 'd-me', { again: true })).beat === 79);
  for (let i = 0; i < 40; i++) await send(0, 'd-fake' + i, {}, { ip: '10.77.0.9' });
  ok('d-network-cap', (await send(100, 'd-me', { again: true })).beat === Math.round((30 / 49) * 100), JSON.stringify(await send(100, 'd-me', { again: true })));
  const m = (word, ua, p = 'fruit') => post('/api/d', { p, m: word }, { ua });
  await m('Snozzberry', 'd-a'); await m('snozzberry ', 'd-a'); await m('snozzberry', 'd-b'); await m('<b>x</b>', 'd-b');
  ok('d-missed-bad-prompt', (await m('x', 'd-a', 'NOT ok')).status === 400);
  const x = (await (await admin('/api/x')).json()).missed;
  ok('d-missed', x[0]?.word === 'snozzberry' && x[0].people === 2 && !x.some((r) => /[<>]/.test(r.word)), JSON.stringify(x));
  const r = await (await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ p: 'fruit', m: 'snozzberry', action: 'added' }) })).json();
  ok('d-missed-resolve', r.resolved === 2 && !(await (await admin('/api/x')).json()).missed.some((q) => q.word === 'snozzberry'));
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
