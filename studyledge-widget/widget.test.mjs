// Run: node widget.test.mjs. Checks the day arithmetic and that a failed load changes nothing.
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
let reply, ok = true, calls = [];
const node = new Proxy({}, { get: () => () => ({}) });
const box = vm.createContext({ Intl, Date, fetch: async (...a) => (calls.push(a), { ok, status: ok ? 200 : 503, json: async () => reply, text: async () => "" }), widget: null,
  ...Object.fromEntries(["Text", "Spacer", "Button", "Icon"].map(k => [k, node[k]])) });
vm.runInContext(fs.readFileSync(new URL("widget.js", import.meta.url), "utf8") + ";this.lib={lastDays,opensToday,isFirstDay,named,trend}", box);
const { widget, lib } = box, state = structuredClone(widget.initialState);
const load = async (iso, sum, extra = {}) => { reply = { week: [["qwop", 5]], now: [["qwop", 2]], total: { a: sum - 1, b: 1 }, pick: null, ...extra }; const ctx = { state, now: Date.parse(iso), locale: "en-US" }; await widget.load(ctx); return ctx; };
const bars = ctx => [...lib.lastDays(ctx).map(d => d.opens)];

let c = await load("2026-03-02T15:00:00Z", 100);
assert(lib.isFirstDay(c)); assert.equal(lib.opensToday(c), 0);
c = await load("2026-03-03T04:59:00Z", 130);                 // still Mar 2 in New York
assert(lib.isFirstDay(c)); assert.equal(lib.opensToday(c), 30);
c = await load("2026-03-03T05:01:00Z", 131);                 // Mar 3
assert(!lib.isFirstDay(c)); assert.equal(lib.opensToday(c), 0);
assert.deepEqual(bars(c), [null, null, null, null, null, 31, 0]);
c = await load("2026-03-05T15:00:00Z", 200);                 // Mar 4 missing: Mar 3 and 4 unknown
c = await load("2026-03-05T16:00:00Z", 212);
assert.deepEqual(bars(c), [null, null, null, 31, null, null, 12]);
assert.equal(lib.trend(c).label, "Popular this week");
c = await load("2026-03-05T17:00:00Z", 212, { now: [["duck-life-4", 3]] });
assert.equal(lib.trend(c).name, "Duck Life 4"); assert.equal(lib.trend(c).count, "3 people");

const before = JSON.stringify(state);
reply = { week: [], now: [], total: {} };
await assert.rejects(() => widget.load({ state, now: Date.parse("2026-03-06T15:00:00Z") }));
ok = false;
await assert.rejects(() => widget.load({ state, now: Date.parse("2026-03-06T15:00:00Z") }));
assert.equal(JSON.stringify(state), before);
ok = true;
for (let d = 6; d < 30; d++) c = await load(`2026-03-${String(d).padStart(2, "0")}T15:00:00Z`, 212 + d * 10);
assert.equal(Object.keys(state.days).length, 7);
assert.deepEqual(bars(c), [10, 10, 10, 10, 10, 10, 0]);
assert(calls.every(a => a.length === 1 && a[0] === "https://studyledge.com/api/t"));   // plain GETs to one address
console.log("ok");
