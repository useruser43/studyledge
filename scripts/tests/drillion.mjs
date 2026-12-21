// Drillion's answer matching and lists (no server or browser needed).
//   node scripts/tests/drillion.mjs
import fs from 'node:fs';
import os from 'node:os';
const dir = `${os.homedir()}/Documents/studyledge-files/apps/drillion/`;
globalThis.window = undefined;
(0, eval)(fs.readFileSync(dir + 'match.js', 'utf8'));
const w = {}; new Function('window', fs.readFileSync(dir + 'prompts.js', 'utf8'))(w);
for (const p of w.DRILLION_DATA) new Function('DRILLION_LISTS', fs.readFileSync(`${dir}lists/${p.id}.js`, 'utf8'))(w.DRILLION_LISTS);
const data = w.DRILLION_DATA, { load, match, norm, dailySet } = globalThis.Drill;
let failed = 0;
const ok = (name, cond, info = '') => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); };
const lists = Object.fromEntries(data.map((p) => [p.id, load(p.id, w.DRILLION_LISTS[p.id])]));
const say = (r) => r.hit ? `${r.fixed ? '~' : ''}${r.hit.name}` : r.maybe ? 'maybe ' + r.maybe.map((a) => a.name).join('/') : 'none';
const is = (id, typed, want) => { const got = say(match(lists[id], typed)); ok(`${id}: "${typed}" → ${want}`, norm(got) === norm(want) && got[0] === want[0] || got.toLowerCase() === want.toLowerCase(), `got ${got}`); };

// Autocorrect, as the owner asked for it.
is('animal', 'kagnaroo', '~kangaroo');
is('animal', 'elefant', '~elephant');
is('animal', 'Dogs', 'dog');
is('animal', 'hipopotamus', '~hippo');
is('fruit', 'strawbery', '~strawberry');
is('country', 'phillipines', '~Philippines');
is('country', 'the usa', 'United States');
is('country', 'cote divoire', 'Ivory Coast');
is('country', 'Niger', 'Niger');
is('country', 'Nigeria', 'Nigeria');
is('pokemon', 'pickachu', '~Pikachu');
is('bird', 'penguins', 'penguin');
// Two answers equally close, or too far to fix safely: ask.
ok('iram asks Iran or Iraq', /^maybe /.test(say(match(lists.country, 'iram'))) && /Iran/.test(say(match(lists.country, 'iram'))), say(match(lists.country, 'iram')));
// Nonsense stays out.
for (const [id, t] of [['country', 'asdfgh'], ['animal', 'qwertyuiop'], ['element', 'banana'], ['fruit', 'zzz'], ['state', 'France']]) ok(`${id}: "${t}" refused`, !match(lists[id], t).hit, say(match(lists[id], t)));

// Famous answers must be there: these caught missing data once.
const must = {
  uscity: 'Los Angeles,New York,Nashville,Austin', bigcity: 'London,Paris,Sydney,Seoul', film: 'Titanic,Shrek,Finding Nemo,Avatar,Frozen', footballer: 'Messi,Ronaldo,Lionel Messi', tennis: 'Federer,Djokovic',
  author: 'Dr Seuss,Jane Austen,JK Rowling', tv: 'The Simpsons,Spongebob,Friends', island: 'Jamaica,Puerto Rico,Hawaii', lake: 'Tahoe,Superior,Erie', river: 'Nile,Amazon,Thames', element: 'Gold,Aluminium,Aluminum', club: 'Barcelona,Chelsea',
  pokemon: 'Lucario,Greninja,Eevee', capital: 'Washington DC,Kyiv,Canberra', volcano: 'Vesuvius,Mount St Helens', airline: 'Delta,Ryanair', anime: 'Naruto,One Piece', 'w-ology': 'biology,technology', animal: 'human,hippo,rhino', language: 'Mandarin,ASL',
};
for (const [id, names] of Object.entries(must)) for (const n of names.split(',')) { const r = match(lists[id], n); ok(`${id} has ${n}`, r.hit && !r.fixed, say(r)); }

ok('210 prompts', data.length === 210, String(data.length));
ok('one top answer each', data.every((p) => lists[p.id].answers.filter((a) => a.tier === 'D').length === 1));
{ // Every listed name, typed exactly, scores as itself.
  const bad = []; for (const p of data) for (const a of lists[p.id].answers) if (match(lists[p.id], a.name).hit !== a) bad.push(p.id + ':' + a.name);
  ok('every answer matches itself', bad.length === 0, `${bad.length} ${bad.slice(0, 8)}`);
}
{ // 30 dailies without a repeat, and the next pass is a different order.
  const all = Array.from({ length: 30 }, (_, i) => dailySet(i + 1, 210)).flat();
  ok('30 days, no repeats', new Set(all).size === 210);
  ok('second pass differs', dailySet(31, 210).join() !== dailySet(1, 210).join());
}
{ // One slip in a common answer is fixed (or asked about), and to the right thing.
  let n = 0, right = 0, wrong = [];
  for (const p of data) for (const a of lists[p.id].answers.filter((x) => 'TB'.includes(x.tier) && x.name.length >= 6)) {
    const s = a.name.toLowerCase(), i = 2, t = s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2), r = match(lists[p.id], t);
    n++; if (r.hit === a || r.maybe?.includes(a)) right++; else wrong.push(`${p.id}:${t}→${say(r)}`);
  }
  ok(`swapped letters: ${right} of ${n} understood`, right / n > 0.97, wrong.slice(0, 12).join(' | '));
}
{ const t = performance.now(); for (const id of ['pokemon', 'animal', 'w-tion', 'uscity']) match(lists[id], 'qwertyuiopas'); const ms = (performance.now() - t) / 4; ok(`checking a wrong answer is quick (${ms.toFixed(0)} ms)`, ms < 60); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
