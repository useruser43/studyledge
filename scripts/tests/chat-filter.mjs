// Friend room filter rules (worker/chat-filter.ts): node scripts/tests/chat-filter.mjs
const { checkMessage: m, checkName: n } = await import(new URL('../../worker/chat-filter.ts', import.meta.url).href);
const cases = [
 ['hi! wanna race on slope?', true], ['this hit hard', true], ['good night', true], ['the class is boring', true],
 ['that was a classic', true], ['cut the rope is fun', true], ['happen is weird', true], ['something cool', true],
 ['gg 😂🔥', true], ["let's do retro bowl", true], ['thorny bush', true], ['wait for me', true], ['ok bye.', true],
 ['my number is 555', false], ['add me on snap', false], ['s n a p c h a t', false], ['snaaapchat', false], ['what school u go to', false],
 ['how old r u', false], ['five five five one two', false], ['go to cool.com', false], ['cool dot com', false], ['@bob', false],
 ['f u c k', false], ['sh!t', false], ['fuuuuck', false], ['ѕnapchat', false], ['🅢🅝🅐🅟', false], ['ⓢⓝⓐⓟ', false], ['wtf', false],
 ['you are a b i t c h', false], ['привет', false], ['send me a pic', false], ['kill yourself', false], ['f​uck', false], ['x'.repeat(121), false],
 ['ass', false], ['one two three four', false], ['①②', false],
];
let bad = 0;
for (const [t, want] of cases) { const r = m(t); if (r.ok !== want) { bad++; console.log('WRONG', JSON.stringify(t), JSON.stringify(r)); } }
for (const [t, want] of [['Sam', true], ['mary jane', true], ['Snap', false], ['a', false], ['Bob1', false], ['Ass', false], ['Sam Lee Kim', false]]) { const r = n(t); if (r.ok !== want) { bad++; console.log('WRONG name', t, r); } }
console.log(bad ? `${bad} wrong` : 'all filter cases right', n('mary jane'));
