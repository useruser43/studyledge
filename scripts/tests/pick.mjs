// Rules for the Break Room's Rising pick / Daily pick (worker/pick.ts).
// Run: node scripts/tests/pick.mjs   (Node 22+; reads the .ts file directly)
import { choosePick, nyDay, nyMidnightHour, addDays, dayNumber, MIN_RISE } from '../../worker/pick.ts';

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`);
  if (!cond) failed++;
};
const base = { day: '2026-12-14', pool: ['p1', 'p2', 'p3', 'p4'], recent: new Set(), eligible: new Set(['a', 'b', 'c', 'd', 'p1', 'p2', 'p3', 'p4']) };
const pick = (o) => choosePick({ ...base, yesterday: {}, prior: {}, ...o });
const rotationStart = base.pool[dayNumber(base.day) % base.pool.length];

ok('min-rise-is-3', MIN_RISE === 3, String(MIN_RISE));
// Biggest rise in extra people wins: yesterday minus the average of the 7 days before.
{
  const p = pick({ yesterday: { a: 30, b: 2 }, prior: { a: 140, b: 0 } }); // a: 30-20=+10, b: +2
  ok('rise-by-extra-people', p?.s === 'a' && p.kind === 'rise', JSON.stringify(p));
}
// Extra people beats percentage: c rose 0.1→5 (+4.9), d rose 20→30 (+10).
{
  const p = pick({ yesterday: { c: 5, d: 30 }, prior: { c: 0.7, d: 140 } });
  ok('people-over-percent', p?.s === 'd', JSON.stringify(p));
}
// Ties on extra people go to the bigger percentage rise.
{
  const p = pick({ yesterday: { a: 24, b: 4 }, prior: { a: 140, b: 0 } }); // a +4 (20%), b +4 (new)
  ok('tie-to-percent', p?.s === 'b', JSON.stringify(p));
}
// Under 3 extra people is not a rise: fall back to the rotation.
{
  const p = pick({ yesterday: { a: 2 }, prior: {} });
  ok('quiet-day-rotation', p?.s === rotationStart && p.kind === 'rotation', JSON.stringify(p));
  const q = pick({ yesterday: { a: 3 }, prior: {} });
  ok('exactly-3-counts', q?.s === 'a' && q.kind === 'rise', JSON.stringify(q));
}
// No data at all: rotation.
{
  const p = pick({});
  ok('no-data-rotation', p?.s === rotationStart && p.kind === 'rotation', JSON.stringify(p));
}
// 7-day break: the top riser picked recently is skipped for the next riser.
{
  const p = pick({ yesterday: { a: 20, b: 6 }, prior: {}, recent: new Set(['a']) });
  ok('break-next-riser', p?.s === 'b' && p.kind === 'rise', JSON.stringify(p));
  const q = pick({ yesterday: { a: 20 }, prior: {}, recent: new Set(['a']) });
  ok('break-falls-to-rotation', q?.kind === 'rotation' && q.s !== 'a', JSON.stringify(q));
}
// The rotation also skips recent picks and titles that aren't eligible.
{
  const p = pick({ recent: new Set([rotationStart]) });
  ok('rotation-skips-recent', p?.kind === 'rotation' && p.s !== rotationStart && base.pool.includes(p.s), JSON.stringify(p));
  const el = new Set(base.eligible); el.delete(rotationStart);
  const q = pick({ eligible: el });
  ok('rotation-skips-ineligible', q?.kind === 'rotation' && q.s !== rotationStart, JSON.stringify(q));
}
// Broken or hidden titles (not eligible) never win as a rise.
{
  const el = new Set(base.eligible); el.delete('a');
  const p = pick({ yesterday: { a: 50, b: 5 }, prior: {}, eligible: el });
  ok('ineligible-never-rises', p?.s === 'b', JSON.stringify(p));
}
// Everything blocked: still something from the pool rather than nothing.
{
  const p = pick({ recent: new Set(base.pool) });
  ok('all-recent-still-picks', p?.kind === 'rotation' && base.pool.includes(p.s), JSON.stringify(p));
  const q = pick({ eligible: new Set() });
  ok('nothing-eligible-null', q === null, JSON.stringify(q));
}
// New York days.
{
  ok('ny-day-before-midnight', nyDay(new Date('2026-12-14T04:30:00Z')) === '2026-12-13'); // 23:30 EST
  ok('ny-day-after-midnight', nyDay(new Date('2026-12-14T05:30:00Z')) === '2026-12-14');
  ok('ny-midnight-winter', nyMidnightHour('2026-12-14') * 3600000 === Date.parse('2026-12-14T05:00:00Z'));
  ok('ny-midnight-summer', nyMidnightHour('2026-07-04') * 3600000 === Date.parse('2026-07-04T04:00:00Z'));
  ok('add-days', addDays('2026-12-01', -1) === '2026-11-30' && addDays('2026-12-31', 1) === '2027-01-01');
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
