// Friend room filter rules (worker/chat-filter.ts): node scripts/tests/chat-filter.mjs
const { checkMessage: m, checkName: n } = await import(new URL('../../worker/chat-filter.ts', import.meta.url).href);
const cases = [
 ['hi! wanna race on slope?', true], ['this hit hard', true], ['good night', true], ['the class is boring', true],
 ['that was a classic', true], ['cut the rope is fun', true], ['happen is weird', true], ['something cool', true],
 ['gg 😂🔥', true], ["let's do retro bowl", true], ['thorny bush', true], ['wait for me', true], ['ok bye.', true],
 ['my number is 555', false], ['add me on snap', false], ['s n a p c h a t', false], ['snaaapchat', false], ['what school u go to', false],
 ['how old r u', false], ['five five five one two', false], ['go to cool.com', false], ['cool dot com', false], ['@bob', false],
 ['f u c k', false], ['sh!t', false], ['fuuuuck', false], ['ѕnapchat', false], ['🅢🅝🅐🅟', false], ['ⓢⓝⓐⓟⓒⓗⓐⓣ', false], ['wtf', true],
 ['you are a b i t c h', false], ['привет', false], ['send me a pic', false], ['kill yourself', false], ['f​uck', false], ['x'.repeat(121), false],
 ['ass', true], ['one two three four', true], ['①②', true],
 // Loosened 2026-12-18
 ['hi, me too', true], ['yes, to be honest', true], ['ok. be right back', true], ['nice. gg', true], ['ok, gg', true], ['wait...me too', true],
 ['i got 1250', true], ['level 99!', true], ['top 10%', true], ['im #1', true], ['did you see that on youtube', true], ['oh snap', true],
 ['my phone died', true], ['my phone number', false], ['my xbox broke', true], ['xbox or steam?', true], ['number one', true], ['how old is this one', true], ['call me crazy', true], ['ig so', true],
 // Still blocked
 ['cool.com', false], ['cool .com', false], ['cool , com', false], ['t.me/bob', false], ['www cool', false], ['discord.gg/abc', false], ['http://x', false],
 ['sh1t', false], ['5napchat', false], ['fvck n1gger', false], ['p0rn', false], ['whats ur snap', false], ['my ig is bob', false], ['ur number?', false],
 ['add me bob#1234', false], ['bob#1234', false], ['i live at 12 oak street', false], ['5550101', false], ['555 five five', false], ['what is your age', false],
 ['how old are you', false], ['text me', false], ['meet up', false], ['nudes', false], ['weed', false], ['kill urself', false],
];
let bad = 0;
for (const [t, want] of cases) { const r = m(t); if (r.ok !== want) { bad++; console.log('WRONG', JSON.stringify(t), JSON.stringify(r)); } }
for (const [t, want] of [['Sam', true], ['mary jane', true], ['Snap', false], ['a', false], ['Bob1', false], ['Ass', false], ['Wtf', false], ['Steam', false], ['Sam Lee Kim', false]]) { const r = n(t); if (r.ok !== want) { bad++; console.log('WRONG name', t, r); } }
console.log(bad ? `${bad} wrong` : 'all filter cases right', n('mary jane'));
