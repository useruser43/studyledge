// The Break Room's pick of the day (no imports: tested directly by
// scripts/tests/pick.mjs).
//
// Rising pick: the title whose people yesterday (New York day) most exceeded
// its average day over the 7 days before. Ties go to the bigger percentage
// rise. It needs at least MIN_RISE extra people; otherwise the Daily pick
// rotation is used. A title picked in the last BREAK_DAYS days can't be
// picked again, and broken or hidden titles never are (callers pass only
// eligible titles).

export const MIN_RISE = 3;
export const BREAK_DAYS = 7;
export const AVERAGE_DAYS = 7;

export type Pick = { s: string; kind: 'rise' | 'rotation' };

const nyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
/** The New York calendar day, as YYYY-MM-DD. */
export const nyDay = (d = new Date()) => nyFormat.format(d);

const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
/** Days since 1970-01-01 for a YYYY-MM-DD day (the rotation's position). */
export const dayNumber = (day: string) => { const [y, m, d] = parts(day); return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000); };
export const addDays = (day: string, n: number) => new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);

/** The hour number (hours since 1970, as stored in opens.hour) when a New York day starts. */
export function nyMidnightHour(day: string): number {
  const utcMidnight = dayNumber(day) * 24;
  // New York midnight is 04:00 or 05:00 UTC; take the first hour that is already that day.
  for (let h = utcMidnight + 3; h <= utcMidnight + 6; h++) if (nyDay(new Date(h * 3_600_000)) === day) return h;
  return utcMidnight + 5;
}

export function choosePick(o: {
  day: string;
  yesterday: Record<string, number>; // people per title yesterday
  prior: Record<string, number>; // people per title, summed over the 7 days before
  eligible: Set<string>; // on the shelf and not broken
  recent: Set<string>; // picked in the last 7 days
  pool: string[]; // the Daily pick rotation, in order
}): Pick | null {
  const risers = Object.entries(o.yesterday)
    .filter(([s]) => o.eligible.has(s) && !o.recent.has(s))
    .map(([s, n]) => {
      const avg = (o.prior[s] ?? 0) / AVERAGE_DAYS;
      const rise = n - avg;
      return { s, rise, pct: avg > 0 ? rise / avg : Infinity };
    })
    .filter((r) => r.rise >= MIN_RISE)
    .sort((a, b) => b.rise - a.rise || b.pct - a.pct || a.s.localeCompare(b.s));
  if (risers.length) return { s: risers[0].s, kind: 'rise' };

  const pool = o.pool.filter((s) => o.eligible.has(s));
  if (!pool.length) return null;
  // Same starting point as the page's own fallback (pool[day % length]), then
  // the next title that isn't on its break.
  const start = o.pool.length ? dayNumber(o.day) % o.pool.length : 0;
  const ordered = [...o.pool.slice(start), ...o.pool.slice(0, start)].filter((s) => o.eligible.has(s));
  return { s: ordered.find((s) => !o.recent.has(s)) ?? ordered[0], kind: 'rotation' };
}
