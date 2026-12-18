// API tests for thumbs up/down (/api/v) and friend rooms (/api/c, worker/chat.ts).
// Same local Worker as api.mjs (fresh local database):
//   rm -rf .wrangler/state && npm run build
//   npx wrangler dev --local --port 8787 --var DEV:1 --var ADMIN_KEY_SHA256:$(printf testkey | sha256sum | cut -d' ' -f1) &
//   node scripts/tests/rooms.mjs
// Filter rules alone: node scripts/tests/chat-filter.mjs
const B = process.env.API_BASE ?? 'http://localhost:8787';
const ORIGIN = 'http://localhost:8787';
const KEY = process.env.ADMIN_KEY ?? 'testkey';
const SLUG = 'qwop';

let failed = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); if (!cond) failed++; };
let n = 0;
const post = (path, body, { ua = 'ua-' + n++, ip, origin = ORIGIN } = {}) =>
  fetch(B + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'User-Agent': ua, 'CF-Connecting-IP': ip ?? `10.9.${n % 250}.${(n * 7) % 250}` }, body: JSON.stringify(body) });
const admin = (path, init = {}) => fetch(B + path, { ...init, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A room member: collects every message; next(type) waits for one of that type.
function join(code, name, slug = SLUG, ip = '10.1.1.' + (n++ % 250), key = '') {
  const ws = new WebSocket(`${B.replace('http', 'ws')}/api/c/ws?c=${code}&n=${encodeURIComponent(name)}&s=${slug}${key ? '&k=' + key : ''}`, { headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip } });
  const got = [];
  const waiters = [];
  ws.onmessage = (e) => { const d = JSON.parse(e.data); got.push(d); waiters.splice(0).forEach((w) => w()); };
  ws.closed = new Promise((r) => { ws.onclose = (e) => r(e.code); });
  ws.next = async (t, ms = 3000) => {
    const end = Date.now() + ms;
    for (;;) {
      const i = got.findIndex((d) => d.t === t);
      if (i >= 0) return got.splice(i, 1)[0];
      if (Date.now() > end) return null;
      await Promise.race([new Promise((r) => waiters.push(r)), wait(100)]);
    }
  };
  ws.say = (m) => ws.send(JSON.stringify({ t: 'say', m }));
  return ws;
}

// --- votes ---
{
  const a = await post('/api/v', { s: SLUG, v: 1 }, { ua: 'voter-a', ip: '10.2.0.1' });
  const j = await a.json();
  ok('v-up', a.status === 200 && j.up === 1 && j.down === 0, JSON.stringify(j));
  const again = await (await post('/api/v', { s: SLUG, v: 1 }, { ua: 'voter-a', ip: '10.2.0.1' })).json();
  ok('v-once-per-person', again.up === 1, JSON.stringify(again));
  const flip = await (await post('/api/v', { s: SLUG, v: -1 }, { ua: 'voter-a', ip: '10.2.0.1' })).json();
  ok('v-change', flip.up === 0 && flip.down === 1, JSON.stringify(flip));
  const undo = await (await post('/api/v', { s: SLUG, v: 0 }, { ua: 'voter-a', ip: '10.2.0.1' })).json();
  ok('v-take-back', undo.up === 0 && undo.down === 0, JSON.stringify(undo));
  for (let i = 0; i < 8; i++) await post('/api/v', { s: SLUG, v: 1 }, { ua: 'class-' + i, ip: '10.3.0.1' });
  const capped = await (await post('/api/v', { s: SLUG, v: 1 }, { ua: 'class-x', ip: '10.3.0.1' })).json();
  ok('v-network-cap', capped.up === 5, JSON.stringify(capped));
  ok('v-bad-value', (await post('/api/v', { s: SLUG, v: 5 })).status === 400);
  ok('v-bad-title', (await post('/api/v', { s: 'nope', v: 1 })).status === 400);
  ok('v-bad-origin', (await post('/api/v', { s: SLUG, v: 1 }, { origin: 'https://evil.example' })).status === 403);
  const o = await (await post('/api/o', { s: SLUG })).json();
  ok('o-has-score', o.up === 5 && o.down === 0, JSON.stringify(o));
}

// --- rooms: create, join, limits ---
ok('c-on', (await (await fetch(B + '/api/c')).json()).ok === true);
const badName = await post('/api/c', { n: 'snap' }, { ip: '10.4.0.1' });
ok('c-new-bad-name', badName.status === 400 && /name/i.test((await badName.json()).why ?? ''));
ok('c-join-bad-name', (await post('/api/c/join', { c: 'BBBBBB', n: 'Ass' })).status === 400);
const made = await post('/api/c', { n: 'Sam' }, { ip: '10.4.0.1' });
const { code, expires } = await made.json();
ok('c-new', made.status === 200 && /^[BCDFGHJKLMNPQRSTVWXZ]{6}$/.test(code) && expires > Date.now() + 23 * 3600e3, `${made.status} ${code}`);
ok('c-join-ok', (await post('/api/c/join', { c: code.toLowerCase() })).status === 200);
ok('c-join-bad', (await post('/api/c/join', { c: 'ZZZZZZ' })).status === 404);
for (let i = 0; i < 4; i++) await post('/api/c', { n: 'Sam' }, { ip: '10.4.0.1' });
ok('c-new-cap', (await post('/api/c', { n: 'Sam' }, { ip: '10.4.0.1' })).status === 429);
for (let i = 0; i < 30; i++) await post('/api/c/join', { c: 'XXXXXX' }, { ip: '10.5.0.1' });
ok('c-guess-cap', (await post('/api/c/join', { c: code }, { ip: '10.5.0.1' })).status === 429);
ok('c-real-joins-free', (await post('/api/c/join', { c: code }, { ip: '10.4.0.1' })).status === 200);
{
  // fetch() can't send an Upgrade header, so ask curl for the status.
  const { execFileSync } = await import('node:child_process');
  const status = (q, origin) => execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Upgrade: websocket', '-H', 'Connection: Upgrade', '-H', `Origin: ${origin}`, `${B}/api/c/ws?${q}`]).toString();
  ok('ws-bad-name', status(`c=${code}&n=Snap&s=${SLUG}`, ORIGIN) === '400');
  ok('ws-bad-origin', status(`c=${code}&n=Sam&s=${SLUG}`, 'https://evil.example') === '403');
  ok('ws-bad-title', status(`c=${code}&n=Sam&s=nope`, ORIGIN) === '400');
  ok('ws-no-room', status(`c=QQQQQQ&n=Sam&s=${SLUG}`, ORIGIN) === '404');
}

// --- rooms: talking ---
const sam = join(code, 'sam');
const hello = await sam.next('hello');
ok('ws-hello', hello && hello.code === code && hello.members.length === 1 && hello.members[0].name === 'Sam', JSON.stringify(hello));
const ana = join(code, 'Ana', 'slope');
await ana.next('hello');
let seen = await sam.next('members');
while (seen && !seen.members.some((m) => m.name === 'Ana')) seen = await sam.next('members');
ok('ws-members-title', seen && seen.members.some((m) => m.name === 'Ana' && m.slug === 'slope'), JSON.stringify(seen));
sam.say('hi ana, race me on slope? 😂');
const m1 = await ana.next('msg');
ok('ws-message', m1 && m1.from === 'Sam' && m1.m === 'hi ana, race me on slope? 😂', JSON.stringify(m1));
await wait(1100);
sam.say('add me on snap');
const b1 = await sam.next('blocked');
const leak = await ana.next('msg', 800);
ok('ws-blocked-contact', b1 && /contact/i.test(b1.why) && !leak, JSON.stringify(b1));
await wait(1100);
sam.say('my number is 555 0101');
ok('ws-blocked-number', /number/i.test((await sam.next('blocked'))?.why ?? ''));
await wait(1100);
sam.say('<img src=x onerror=alert(1)>');
ok('ws-blocked-markup', !!(await sam.next('blocked')) && !(await ana.next('msg', 500)));
await wait(1100);
sam.say('one more');
ok('ws-muted-after-3', /slow down/i.test((await sam.next('blocked'))?.why ?? ''));
const dup = join(code, 'SAM');
ok('ws-name-taken', (await dup.closed) === 4002);
await wait(1100);
ana.say('yo');
ana.say('yo again');
ok('ws-rate-limit', /slow down/i.test((await ana.next('blocked'))?.why ?? ''));
const late = join(code, 'Kai');
const lh = await late.next('hello');
ok('ws-history', lh && lh.history.some((l) => l.from === 'Sam' && l.m.startsWith('hi ana')) && lh.history.some((l) => l.m === 'yo'), JSON.stringify(lh?.history));
const extra = [];
for (const nm of ['Bea', 'Cy', 'Dee', 'Eli', 'Fay']) { const w = join(code, nm); await w.next('hello'); extra.push(w); }
ok('ws-full', (await join(code, 'Gus').closed) === 4001);

// Same person opening another page (same browser key) takes over their old
// connection, even in a full room; another browser, or none, can't (2026-12-15).
{
  const K = 'k'.repeat(24);
  extra.pop().close();
  await wait(300);
  const z1 = join(code, 'Zed', SLUG, undefined, K);
  ok('ws-key-hello', !!(await z1.next('hello')));
  ok('ws-key-full-again', (await join(code, 'Gus').closed) === 4001);
  const z2 = join(code, 'zed', '', undefined, K);
  const h2 = await z2.next('hello');
  ok('ws-key-takeover', !!h2 && (await z1.closed) === 4005, JSON.stringify(h2?.members));
  ok('ws-key-one-zed', h2 && h2.members.filter((m) => m.name.toLowerCase() === 'zed').length === 1 && !JSON.stringify(h2).includes(K), JSON.stringify(h2?.members));
  extra.pop().close();
  await wait(300);
  ok('ws-key-other-browser', (await join(code, 'Zed', SLUG, undefined, 'x'.repeat(24)).closed) === 4002);
  ok('ws-key-none', (await join(code, 'Zed').closed) === 4002);
  for (const m of ['my discord', 'my snap', 'add me on insta']) { z2.say(m + ' now'); await z2.next('blocked'); await wait(1100); }
  const z3 = join(code, 'Zed', SLUG, undefined, K);
  await z3.next('hello');
  z3.say('hello there');
  ok('ws-key-mute-carries', /slow down/i.test((await z3.next('blocked'))?.why ?? ''));
  ok('ws-key-takeover-again', (await z2.closed) === 4005);
}

// --- report and owner close ---
ana.send('{"t":"report"}');
ok('ws-report', !!(await ana.next('reported')));
await wait(300);
const x = await (await admin('/api/x')).json();
const rep = x.chatReports?.find((r) => r.code === code);
ok('x-chat-report', rep && rep.reporters.includes('Ana') && rep.lines.some((l) => l.m === 'yo'), JSON.stringify(x.chatReports));
ok('x-rooms-week', x.roomsWeek >= 1, String(x.roomsWeek));
const res = await admin('/api/x/resolve', { method: 'POST', body: JSON.stringify({ c: code, action: 'closed' }) });
ok('x-close', res.status === 200);
ok('ws-closed-by-owner', (await sam.closed) === 4003);
ok('c-join-after-close', (await post('/api/c/join', { c: code })).status === 404);
const x2 = await (await admin('/api/x')).json();
ok('x-report-resolved', !x2.chatReports.some((r) => r.code === code));
for (const w of [ana, late, ...extra]) try { w.close(); } catch {}

// A phone number can't be sent in pieces, even across a reconnect; scores are fine.
{
  const { code } = await (await post('/api/c', { n: 'Dee' }, { ip: '10.78.0.1' })).json();
  const key = 'digitkey00000000000';
  const d = join(code, 'Dee', SLUG, '10.78.0.1', key);
  await d.next('hello');
  d.say('got 1250'); const first = await d.next('msg');
  await wait(1100);
  d.say('now 5550'); const second = await d.next('msg');
  ok('digits-scores-ok', !!first && !!second);
  const d2 = join(code, 'Dee', SLUG, '10.78.0.1', key);
  await d2.next('hello');
  await wait(1100);
  d2.say('and 1234');
  ok('digits-in-pieces-blocked', /numbers/i.test((await d2.next('blocked'))?.why ?? ''));
  d2.say('ok, me too'); ok('words-still-fine', !!(await d2.next('msg')));
  d2.close();
}

// Guessing codes by connecting directly counts like joining does.
{
  const ip = '10.77.0.1';
  const guess = () => fetch(`${B}/api/c/ws?c=BBBBBB&n=Guess&s=`, { method: 'POST' }).then((r) => r.status);
  ok('ws-is-get-only', (await guess()) === 405);
  for (let i = 0; i < 30; i++) await join('BBBBBB', 'Guess', '', ip).closed;
  const r = await post('/api/c/join', { c: 'BBBBBB' }, { ip });
  ok('ws-guesses-count', r.status === 429, String(r.status));
  ok('other-network-unaffected', (await post('/api/c/join', { c: 'BBBBBB' }, { ip: '10.77.0.2' })).status === 404);
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
