// Shared counts (shared() in worker/db.ts): results are reused, not recounted per visitor.
// Same local Worker as api.mjs with a fresh database, but WITHOUT --var SHARED:off.
const B = process.env.API_BASE ?? 'http://localhost:8787';
const post = (p, body, ip) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:8787', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }).then((r) => r.json());
const top = () => fetch(B + '/api/t').then((r) => r.json());
let failed = 0;
const ok = (n, c, i) => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + JSON.stringify(i)}`); if (!c) failed++; };
await post('/api/o', { s: 'qwop' }, '10.1.0.1');
const a = await top();
await post('/api/o', { s: 'bloxorz' }, '10.1.0.2');
const b = await top();
ok('top-counted', a.week?.length === 1 && a.now?.length === 1 && a.total?.qwop === 1 && a.pick, a);
ok('top-reused', JSON.stringify(a) === JSON.stringify(b), b);
const h1 = await post('/api/h', {}, '10.1.0.1');
const h2 = await post('/api/h', {}, '10.1.0.2');
ok('live-reused', h1.live === 1 && h2.live === 1, [h1, h2]);
// After the 30 s reuse time, one of many simultaneous requests recounts and all get an answer.
let best = 0, answered = true;
for (const end = Date.now() + 45000; best < 2 && Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
  const many = await Promise.all(Array.from({ length: 12 }, () => post('/api/h', {}, '10.1.0.3')));
  answered &&= many.every((m) => m.ok && m.live >= 1);
  best = Math.max(best, ...many.map((m) => m.live));
}
ok('live-all-answer', answered);
ok('live-recounted', best >= 2, best);
process.exit(failed ? 1 : 0);
