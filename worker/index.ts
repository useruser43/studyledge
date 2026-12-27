// Stats Worker: handles /api/* only (wrangler.jsonc run_worker_first); every
// other request is a static file from dist/.
//
//   POST /api/o            {s}          count an open (once per visitor, title, hour) → {ok, total}
//   POST /api/r            {s, n?}      report a problem (once per visitor, title, day)
//   POST /api/q            {t, n?}      request a title by name (once per visitor and name); owner-only list
//   POST /api/h            {}           live heartbeat from an open Break Room page (every 2 min) → {ok, live}
//   POST /api/v            {s, v}       thumbs up (1), down (-1) or take back (0) → {ok, up, down}
//   GET  /api/c                         are friend rooms on? → {ok}
//   POST /api/c            {n}          start a friend room as name n → {ok, code, expires} (400 {why} for a bad name)
//   POST /api/c/join       {c, n?}      check a room code (and name) before connecting → {ok, code, expires} or 404
//   GET  /api/c/ws?c=&n=&s=             WebSocket into room c as name n, on title s ('' = the shelf) (see chat.ts)
//   GET  /api/t                         top this week, trending (people, last 4 hours), all-time totals,
//                                       and today's pick {s, kind: 'rise' | 'rotation'} (see pick.ts)
//   POST /api/d            {d, v, again?}  Drillion daily finished: day d (New York), score v → {ok, beat} (% of others, null under 20 people)
//                          {p, m}          Drillion: answer m should count for prompt p; owner-only list
//   GET  /api/x            (admin)      full stats for the weekly briefing
//   POST /api/x/resolve    (admin) {s, action}   mark a title's open reports handled
//                          (admin) {q, action}   mark a request handled (q = its key; action added | dismissed)
//                          (admin) {p, m, action}  drop a Drillion answer from the list (action added | dismissed)
//                          (admin) {c, action}   handle a friend room's reports (action closed | dismissed; closed ends the room)
//
// Only Break Room pages call these. Admin calls need "Authorization: Bearer <key>";
// only the key's SHA-256 is stored here (ADMIN_KEY_SHA256 in wrangler.jsonc).
import { room } from '../src/data/room';
import { type Env, ensureSchema, shared, salt, sha256, today, hourNumber, visitor, network } from './db';
import { dailyOrder } from '../src/data/daily-picks';
import { checkName } from './chat-filter';
import { ChatRoom, ROOM_HOURS } from './chat';
import { type Pick, choosePick, nyDay, nyMidnightHour, addDays, AVERAGE_DAYS, BREAK_DAYS } from './pick';

const SITE_ORIGINS = ['https://studyledge.com', 'https://www.studyledge.com'];
const DEV_ORIGINS = ['http://localhost:8787', 'http://127.0.0.1:8787'];
const MAX_BODY = 1024;
const MAX_NOTE = 200;
const BROKEN_REPORTERS = 3;
const BROKEN_DAYS = 14;
const TOP_N = 12;
const TRENDING_HOURS = 4;
const KEEP_OPENS_DAYS = 60;
// Limits per network (one internet address, e.g. a whole school): opens
// counted per hour, reports per day, and people counted toward the Rising pick.
const OPENS_PER_NETWORK_HOUR = 60;
const REPORTS_PER_NETWORK_DAY = 10;
const REQUESTS_PER_NETWORK_DAY = 5;
const MAX_REQUEST = 80;
// Live counter: people whose page sent a heartbeat in the last 5 minutes,
// at most 20 counted per network so one machine can't fake a crowd.
const LIVE_MINUTES = 5;
const LIVE_PER_NETWORK = 20;
// How long shared counts are reused before recounting, in seconds (shared() in db.ts).
const LIVE_SECONDS = 30;
const TOP_SECONDS = 600;
// The private report's counts from opens read tens of thousands of rows, and a
// local dashboard asks every 5 minutes, so they are recounted at most hourly.
const REPORT_SECONDS = 3600;
const RISE_PEOPLE_PER_NETWORK = 2;
// Votes: at most this many people per network count toward one title's score
// each day, so a classroom (or one machine) can't swing it alone.
const VOTES_PER_NETWORK_TITLE = 5;
// Friend rooms: new rooms per network per day, and code guesses per network per hour.
const ROOMS_PER_NETWORK_DAY = 5;
const ROOM_TRIES_PER_NETWORK_HOUR = 30;
// Drillion: scores per network per day, people needed before comparing, and missed answers per network per day.
const DRILL_PER_NETWORK_DAY = 30;
const DRILL_MIN_PEOPLE = 20;
const MISSED_PER_NETWORK_DAY = 20;
const DRILL_PROMPT = /^[a-z0-9-]{1,30}$/;
const ROOM_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels (no words), no digits
const ROOM_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{6}$/;

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', ...extra },
  });
const fail = (status: number, error: string) => json({ ok: false, error }, status);
const daysAgo = (n: number) => today(new Date(Date.now() - n * 86_400_000));

// The list of real titles, read from the shelf page itself, so hidden or
// removed titles are never accepted. Cached for the life of the isolate.
let slugCache: { at: number; set: Set<string> } | null = null;
async function slugs(env: Env, base: string): Promise<Set<string>> {
  if (slugCache && Date.now() - slugCache.at < 600_000) return slugCache.set;
  const res = await env.ASSETS.fetch(new URL(`/${room}/`, base));
  const html = res.ok ? await res.text() : '';
  const set = new Set<string>();
  for (const m of html.matchAll(new RegExp(`href="/${room}/([a-z0-9-]+)/"`, 'g'))) set.add(m[1]);
  if (set.size) slugCache = { at: Date.now(), set }; // a failed read isn't remembered
  return set;
}

async function readBody(req: Request): Promise<{ s?: unknown; n?: unknown; t?: unknown; q?: unknown; v?: unknown; c?: unknown; d?: unknown; p?: unknown; m?: unknown; again?: unknown; action?: unknown } | Response> {
  if (!(req.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return fail(415, 'json only');
  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_BODY) return fail(413, 'too large');
  const text = await req.text();
  if (text.length > MAX_BODY) return fail(413, 'too large');
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' ? body : fail(400, 'bad body');
  } catch {
    return fail(400, 'bad json');
  }
}

// Typed text, cleaned: no control or markup characters, spaces collapsed.
const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>`\[\]|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const requestKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

async function requestList(db: D1Database) {
  const rows = (await db
    .prepare('SELECT key, name, note, net, visitor, created FROM requests WHERE resolved IS NULL ORDER BY created')
    .all<{ key: string; name: string; note: string; net: string; visitor: string; created: string }>()).results;
  const g = new Map<string, { key: string; names: string[]; notes: string[]; people: Set<string>; first: string; last: string }>();
  for (const r of rows) {
    const e = g.get(r.key) ?? { key: r.key, names: [], notes: [], people: new Set<string>(), first: r.created, last: r.created };
    if (!e.names.includes(r.name)) e.names.push(r.name);
    if (r.note) e.notes.push(r.note);
    e.people.add(r.visitor);
    e.last = r.created;
    g.set(r.key, e);
  }
  return [...g.values()]
    .map((e) => ({ key: e.key, names: e.names, notes: e.notes, people: e.people.size, first: e.first, last: e.last }))
    .sort((a, b) => b.people - a.people || (a.last < b.last ? 1 : -1));
}

async function score(db: D1Database, slug: string) {
  const r = await db
    .prepare('SELECT COALESCE(SUM(v = 1), 0) AS up, COALESCE(SUM(v = -1), 0) AS down FROM votes WHERE slug = ?')
    .bind(slug)
    .first<{ up: number; down: number }>();
  return { up: r?.up ?? 0, down: r?.down ?? 0 };
}

async function chatReportList(db: D1Database) {
  const rows = (await db
    .prepare('SELECT code, reporter, created, lines FROM chat_reports WHERE resolved IS NULL ORDER BY created')
    .all<{ code: string; reporter: string; created: string; lines: string }>()).results;
  const g = new Map<string, { code: string; reporters: string[]; first: string; last: string; lines: unknown[] }>();
  for (const r of rows) {
    const e = g.get(r.code) ?? { code: r.code, reporters: [], first: r.created, last: r.created, lines: [] };
    e.reporters.push(r.reporter);
    e.last = r.created;
    e.lines = JSON.parse(r.lines); // the latest snapshot
    g.set(r.code, e);
  }
  return [...g.values()];
}

const missedList = async (db: D1Database) =>
  (await db
    .prepare('SELECT prompt, word, COUNT(*) AS people FROM drill_missed GROUP BY prompt, word ORDER BY people DESC, prompt, word LIMIT 100')
    .all<{ prompt: string; word: string; people: number }>()).results;

// Wrong room codes per network per hour, counted the same way for joining and
// for connecting directly, so codes can't be guessed through either.
const codeTries = async (db: D1Database, net: string) =>
  (await db.prepare('SELECT n FROM chat_tries WHERE net = ? AND hour = ?').bind(net, hourNumber()).first<number>('n')) ?? 0;
const wrongCode = (db: D1Database, net: string) =>
  db.prepare('INSERT INTO chat_tries (net, hour, n) VALUES (?, ?, 1) ON CONFLICT(net, hour) DO UPDATE SET n = n + 1').bind(net, hourNumber()).run();

const siteOrigin = (req: Request, env: Env) => {
  const origin = req.headers.get('Origin') ?? '';
  return SITE_ORIGINS.includes(origin) || (env.DEV === '1' && DEV_ORIGINS.includes(origin));
};

async function isAdmin(req: Request, env: Env): Promise<boolean> {
  const want = env.ADMIN_KEY_SHA256 ?? '';
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  return want.length === 64 && got.length > 0 && (await sha256(got)) === want;
}

// Titles with 3+ different people, on 3+ different networks, reporting a
// problem in the last 14 days (and not yet handled). Older rows without a
// network count as their own.
async function brokenSlugs(db: D1Database): Promise<Set<string>> {
  const rows = await db
    .prepare('SELECT slug FROM reports WHERE resolved IS NULL AND day >= ? GROUP BY slug HAVING COUNT(DISTINCT COALESCE(net, visitor)) >= ?')
    .bind(daysAgo(BROKEN_DAYS - 1), BROKEN_REPORTERS)
    .all<{ slug: string }>();
  return new Set(rows.results.map((r) => r.slug));
}

// Today's pick (New York day), worked out by the first request of the day and
// saved in meta as pick:YYYY-MM-DD, so it's the same for everyone all day.
async function todaysPick(db: D1Database, all: Set<string>): Promise<Pick | null> {
  const day = nyDay();
  const key = `pick:${day}`;
  const saved = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(key).first<string>('v');
  if (saved) return JSON.parse(saved) as Pick;

  // People per title per New York day: day 0 is yesterday, 1..7 the week before.
  // Each network counts for at most RISE_PEOPLE_PER_NETWORK people, so one
  // machine posing as many can't decide the pick on its own.
  const starts = Array.from({ length: AVERAGE_DAYS + 2 }, (_, i) => nyMidnightHour(addDays(day, -i)));
  const cases = starts.slice(1, -1).map((h, i) => `WHEN hour >= ${h} THEN ${i}`).join(' ') + ` ELSE ${AVERAGE_DAYS}`;
  const rows = await db
    .prepare(
      `SELECT slug, d, SUM(MIN(n, ?)) AS n FROM (SELECT slug, COALESCE(net, visitor) AS w, CASE ${cases} END AS d, COUNT(DISTINCT visitor) AS n ` +
        'FROM opens WHERE hour >= ? AND hour < ? GROUP BY slug, w, d) GROUP BY slug, d',
    )
    .bind(RISE_PEOPLE_PER_NETWORK, starts[starts.length - 1], starts[0])
    .all<{ slug: string; d: number; n: number }>();
  const yesterday: Record<string, number> = {};
  const prior: Record<string, number> = {};
  for (const r of rows.results) {
    const into = r.d === 0 ? yesterday : prior;
    into[r.slug] = (into[r.slug] ?? 0) + r.n;
  }

  const broken = await brokenSlugs(db);
  const eligible = new Set([...all].filter((s) => !broken.has(s)));
  const recentKeys = Array.from({ length: BREAK_DAYS }, (_, i) => `pick:${addDays(day, -1 - i)}`);
  const recentRows = await db
    .prepare(`SELECT v FROM meta WHERE k IN (${recentKeys.map(() => '?').join(',')})`)
    .bind(...recentKeys)
    .all<{ v: string }>();
  const recent = new Set(recentRows.results.map((r) => (JSON.parse(r.v) as Pick).s));
  const pool = dailyOrder.filter((s) => all.has(s));

  const pick = choosePick({ day, yesterday, prior, eligible, recent, pool });
  if (!pick) return null;
  // First writer wins, so two requests at midnight can't disagree.
  await db.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)').bind(key, JSON.stringify(pick)).run();
  const v = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(key).first<string>('v');
  return v ? (JSON.parse(v) as Pick) : pick;
}

async function top(db: D1Database) {
  const week = await db
    .prepare('SELECT slug, COUNT(*) AS n FROM opens INDEXED BY opens_day_slug WHERE day >= ? GROUP BY slug ORDER BY n DESC, slug LIMIT ?')
    .bind(daysAgo(6), TOP_N)
    .all<{ slug: string; n: number }>();
  const totals = await db.prepare('SELECT slug, n FROM open_totals').all<{ slug: string; n: number }>();
  const now = await db
    .prepare('SELECT slug, COUNT(DISTINCT visitor) AS n FROM opens INDEXED BY opens_hour WHERE hour > ? GROUP BY slug ORDER BY n DESC, slug LIMIT 24')
    .bind(hourNumber() - TRENDING_HOURS)
    .all<{ slug: string; n: number }>();
  return {
    week: week.results.map((r) => [r.slug, r.n]),
    now: now.results.map((r) => [r.slug, r.n]),
    total: Object.fromEntries(totals.results.map((r) => [r.slug, r.n])),
  };
}

// Everything in the private report that is counted from opens (the big table).
async function openCounts(db: D1Database) {
  const count = async (from: string, to: string) =>
    (await db.prepare('SELECT COUNT(*) AS n FROM opens WHERE day >= ? AND day <= ?').bind(from, to).first<number>('n')) ?? 0;
  const week = await count(daysAgo(6), today());
  const prevWeek = await count(daysAgo(13), daysAgo(7));
  const total = (await db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM open_totals').first<number>('n')) ?? 0;

  const bySlug: Record<string, { week: number; total: number }> = {};
  for (const r of (await db.prepare('SELECT slug, n FROM open_totals').all<{ slug: string; n: number }>()).results)
    bySlug[r.slug] = { week: 0, total: r.n };
  for (const r of (await db.prepare('SELECT slug, COUNT(*) AS n FROM opens INDEXED BY opens_day_slug WHERE day >= ? GROUP BY slug').bind(daysAgo(6)).all<{ slug: string; n: number }>()).results)
    (bySlug[r.slug] ??= { week: 0, total: 0 }).week = r.n;

  const opened30 = (await db.prepare('SELECT DISTINCT slug FROM opens INDEXED BY opens_day_slug WHERE day >= ?').bind(daysAgo(29)).all<{ slug: string }>()).results.map((r) => r.slug);
  return { counted: new Date().toISOString(), opens: { week, prevWeek, total, bySlug }, opened30 };
}

// Reports, requests and rooms are read fresh, so handled items drop off at once.
async function adminStats(env: Env, db: D1Database, all: Set<string>) {
  const { counted, opens, opened30 } = await shared(env, db, 'report', REPORT_SECONDS, () => openCounts(db));

  const rows = (await db
    .prepare('SELECT slug, visitor, day, note, created FROM reports WHERE resolved IS NULL ORDER BY created')
    .all<{ slug: string; visitor: string; day: string; note: string; created: string }>()).results;
  const grouped = new Map<string, { slug: string; visitors: Set<string>; recent: Set<string>; notes: string[]; first: string; last: string }>();
  for (const r of rows) {
    const g = grouped.get(r.slug) ?? { slug: r.slug, visitors: new Set(), recent: new Set(), notes: [], first: r.created, last: r.created };
    g.visitors.add(r.visitor);
    if (r.day >= daysAgo(BROKEN_DAYS - 1)) g.recent.add(r.visitor);
    if (r.note) g.notes.push(r.note);
    g.last = r.created;
    grouped.set(r.slug, g);
  }
  const reports = [...grouped.values()]
    .map((g) => ({ slug: g.slug, reporters: g.visitors.size, recentReporters: g.recent.size, notes: g.notes, first: g.first, last: g.last }))
    .sort((a, b) => b.reporters - a.reporters);
  const brokenSet = await brokenSlugs(db);
  const broken = reports.filter((r) => brokenSet.has(r.slug)).map((r) => r.slug);

  const opened = new Set(opened30);
  const unopened30 = [...all].filter((s) => !opened.has(s)).sort();

  const requests = await requestList(db);
  const chatReports = await chatReportList(db);
  const rooms = (await db.prepare('SELECT COUNT(*) AS n FROM chat_rooms WHERE day >= ?').bind(daysAgo(6)).first<number>('n')) ?? 0;
  return { generated: new Date().toISOString(), counted, opens, reports, broken, unopened30, requests, chatReports, roomsWeek: rooms, missed: await missedList(db) };
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;
  const known = ['/api/o', '/api/r', '/api/q', '/api/h', '/api/t', '/api/v', '/api/d', '/api/c', '/api/c/join', '/api/c/ws', '/api/x', '/api/x/resolve'];
  if (!known.includes(url.pathname.replace(/\/+$/, ''))) return fail(404, 'not found');
  if (!env.DB) return route === 'GET /api/t' ? json({ week: [], now: [], total: {} }) : fail(503, 'no database');
  const db = env.DB;

  switch (route) {
    case 'GET /api/t': {
      try {
        await ensureSchema(db);
        let pick: Pick | null = null;
        try {
          pick = await todaysPick(db, await slugs(env, req.url));
        } catch {}
        return json({ ...(await shared(env, db, 'top', TOP_SECONDS, () => top(db))), pick }, 200, { 'Cache-Control': 'public, max-age=60' });
      } catch (e) {
        console.error(e);
        return json({ week: [], now: [], total: {} });
      }
    }
    case 'POST /api/o':
    case 'POST /api/r': {
      const origin = req.headers.get('Origin') ?? '';
      const allowed = SITE_ORIGINS.includes(origin) || (env.DEV === '1' && DEV_ORIGINS.includes(origin));
      if (!allowed) return fail(403, 'origin');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      const slug = typeof body.s === 'string' ? body.s : '';
      if (!(await slugs(env, req.url)).has(slug)) return fail(400, 'unknown title');
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const who = await visitor(req, s, day);
      const net = await network(req, s, day);
      if (route === 'POST /api/o') {
        const hour = hourNumber();
        const used = (await db.prepare('SELECT COUNT(*) AS n FROM opens WHERE net = ? AND hour = ?').bind(net, hour).first<number>('n')) ?? 0;
        const r = used >= OPENS_PER_NETWORK_HOUR
          ? { meta: { changes: 0 } }
          : await db.prepare('INSERT OR IGNORE INTO opens (slug, visitor, hour, day, net) VALUES (?, ?, ?, ?, ?)').bind(slug, who, hour, day, net).run();
        if (r.meta.changes > 0)
          await db.prepare('INSERT INTO open_totals (slug, n) VALUES (?, 1) ON CONFLICT(slug) DO UPDATE SET n = n + 1').bind(slug).run();
        const total = (await db.prepare('SELECT n FROM open_totals WHERE slug = ?').bind(slug).first<number>('n')) ?? 0;
        return json({ ok: true, total, ...(await score(db, slug)) });
      }
      const note = typeof body.n === 'string' ? body.n.trim().slice(0, MAX_NOTE) : '';
      const used = (await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE net = ? AND day = ?').bind(net, day).first<number>('n')) ?? 0;
      if (used >= REPORTS_PER_NETWORK_DAY) return json({ ok: true, dup: true });
      const r = await db
        .prepare('INSERT OR IGNORE INTO reports (slug, visitor, day, note, created, net) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(slug, who, day, note, new Date().toISOString(), net)
        .run();
      return json(r.meta.changes > 0 ? { ok: true } : { ok: true, dup: true });
    }
    case 'POST /api/h': {
      const origin = req.headers.get('Origin') ?? '';
      const allowed = SITE_ORIGINS.includes(origin) || (env.DEV === '1' && DEV_ORIGINS.includes(origin));
      if (!allowed) return fail(403, 'origin');
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const who = await visitor(req, s, day);
      const net = await network(req, s, day);
      const minute = Math.floor(Date.now() / 60_000);
      await db.prepare('INSERT INTO live (visitor, net, seen) VALUES (?, ?, ?) ON CONFLICT(visitor) DO UPDATE SET seen = excluded.seen, net = excluded.net').bind(who, net, minute).run();
      const live = await shared(env, db, 'live', LIVE_SECONDS, async () => (await db
        .prepare('SELECT COALESCE(SUM(MIN(n, ?)), 0) AS n FROM (SELECT COUNT(*) AS n FROM live WHERE seen > ? GROUP BY net)')
        .bind(LIVE_PER_NETWORK, minute - LIVE_MINUTES)
        .first<number>('n')) ?? 0);
      return json({ ok: true, live: Math.max(1, live) }); // at least the person asking
    }
    case 'POST /api/v': {
      if (!siteOrigin(req, env)) return fail(403, 'origin');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      const slug = typeof body.s === 'string' ? body.s : '';
      const v = body.v;
      if (v !== 1 && v !== -1 && v !== 0) return fail(400, 'v must be 1, -1 or 0');
      if (!(await slugs(env, req.url)).has(slug)) return fail(400, 'unknown title');
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const who = await visitor(req, s, day);
      const net = await network(req, s, day);
      if (v === 0) {
        await db.prepare('DELETE FROM votes WHERE slug = ? AND visitor = ?').bind(slug, who).run();
      } else {
        const mine = await db.prepare('SELECT 1 AS x FROM votes WHERE slug = ? AND visitor = ?').bind(slug, who).first('x');
        const used = mine ? 0 : (await db.prepare('SELECT COUNT(*) AS n FROM votes WHERE slug = ? AND net = ?').bind(slug, net).first<number>('n')) ?? 0;
        if (used < VOTES_PER_NETWORK_TITLE)
          await db
            .prepare('INSERT INTO votes (slug, visitor, net, day, v) VALUES (?, ?, ?, ?, ?) ON CONFLICT(slug, visitor) DO UPDATE SET v = excluded.v')
            .bind(slug, who, net, day, v)
            .run();
      }
      return json({ ok: true, ...(await score(db, slug)) });
    }
    case 'POST /api/d': {
      if (!siteOrigin(req, env)) return fail(403, 'origin');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const who = await visitor(req, s, day);
      const net = await network(req, s, day);
      if (body.m !== undefined) {
        const word = clean(body.m, 60).toLowerCase();
        if (!word || typeof body.p !== 'string' || !DRILL_PROMPT.test(body.p)) return fail(400, 'need p and m');
        const used = (await db.prepare('SELECT COUNT(*) AS n FROM drill_missed WHERE day = ? AND net = ?').bind(day, net).first<number>('n')) ?? 0;
        if (used < MISSED_PER_NETWORK_DAY)
          await db.prepare('INSERT OR IGNORE INTO drill_missed (prompt, word, visitor, net, day) VALUES (?, ?, ?, ?, ?)').bind(body.p, word, who, net, day).run();
        return json({ ok: true });
      }
      // The daily's own day (New York); yesterday's too, for someone who finishes just after midnight.
      const drill = body.d;
      const v = body.v;
      if (typeof drill !== 'string' || ![nyDay(), addDays(nyDay(), -1)].includes(drill)) return fail(400, 'day');
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 700 || v % 5) return fail(400, 'score');
      if (!body.again) {
        const used = (await db.prepare('SELECT COUNT(*) AS n FROM drill_done WHERE day = ? AND net = ?').bind(drill, net).first<number>('n')) ?? 0;
        if (used < DRILL_PER_NETWORK_DAY) {
          const r = await db.prepare('INSERT OR IGNORE INTO drill_done (day, visitor, net) VALUES (?, ?, ?)').bind(drill, who, net).run();
          if (r.meta.changes > 0) await db.prepare('INSERT INTO drill_scores (day, v, n) VALUES (?, ?, 1) ON CONFLICT(day, v) DO UPDATE SET n = n + 1').bind(drill, v).run();
        }
      }
      const c = await db
        .prepare('SELECT COALESCE(SUM(n), 0) AS n, COALESCE(SUM(CASE WHEN v < ? THEN n END), 0) AS below FROM drill_scores WHERE day = ?')
        .bind(v, drill)
        .first<{ n: number; below: number }>();
      return json({ ok: true, beat: c && c.n >= DRILL_MIN_PEOPLE ? Math.min(100, Math.round((c.below / (c.n - 1)) * 100)) : null });
    }
    case 'GET /api/c':
      return json({ ok: !!env.CHAT });
    case 'POST /api/c':
    case 'POST /api/c/join': {
      if (!siteOrigin(req, env)) return fail(403, 'origin');
      if (!env.CHAT) return fail(503, 'no rooms');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      if (route === 'POST /api/c' || body.n !== undefined) {
        const nm = checkName(body.n);
        if (!nm.ok) return json({ ok: false, error: 'name', why: nm.why }, 400);
      }
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const net = await network(req, s, day);
      const now = Date.now();
      if (route === 'POST /api/c') {
        const made = (await db.prepare('SELECT COUNT(*) AS n FROM chat_rooms WHERE net = ? AND day = ?').bind(net, day).first<number>('n')) ?? 0;
        if (made >= ROOMS_PER_NETWORK_DAY) return fail(429, 'too many rooms today');
        for (let i = 0; i < 5; i++) {
          const code = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ROOM_LETTERS[b % ROOM_LETTERS.length]).join('');
          const r = await db
            .prepare('INSERT OR IGNORE INTO chat_rooms (code, net, day, created, expires) VALUES (?, ?, ?, ?, ?)')
            .bind(code, net, day, new Date(now).toISOString(), now + ROOM_HOURS * 3_600_000)
            .run();
          if (r.meta.changes > 0) return json({ ok: true, code, expires: now + ROOM_HOURS * 3_600_000 });
        }
        return fail(500, 'no code');
      }
      // Only wrong codes count toward the limit (guessing), so a busy school
      // network rejoining real rooms never runs out.
      if ((await codeTries(db, net)) >= ROOM_TRIES_PER_NETWORK_HOUR) return fail(429, 'too many tries');
      const code = typeof body.c === 'string' ? body.c.toUpperCase().replace(/[^A-Z]/g, '') : '';
      const room = ROOM_CODE.test(code)
        ? await db.prepare('SELECT expires FROM chat_rooms WHERE code = ? AND closed IS NULL').bind(code).first<{ expires: number }>()
        : null;
      if (!room || room.expires <= now) {
        await wrongCode(db, net);
        return fail(404, 'no room');
      }
      return json({ ok: true, code, expires: room.expires });
    }
    case 'GET /api/c/ws': {
      if (!siteOrigin(req, env)) return fail(403, 'origin');
      if (!env.CHAT) return fail(503, 'no rooms');
      if (req.headers.get('Upgrade') !== 'websocket') return fail(426, 'websocket only');
      const code = url.searchParams.get('c') ?? '';
      const name = checkName(url.searchParams.get('n'));
      const slug = url.searchParams.get('s') ?? '';
      if (!ROOM_CODE.test(code)) return fail(404, 'no room');
      if (!name.ok) return fail(400, 'name');
      if (slug && !(await slugs(env, req.url)).has(slug)) return fail(400, 'unknown title');
      await ensureSchema(db);
      const net = await network(req, await salt(db), today());
      if ((await codeTries(db, net)) >= ROOM_TRIES_PER_NETWORK_HOUR) return fail(429, 'too many tries');
      const room = await db.prepare('SELECT expires FROM chat_rooms WHERE code = ? AND closed IS NULL').bind(code).first<{ expires: number }>();
      if (!room || room.expires <= Date.now()) {
        await wrongCode(db, net);
        return fail(404, 'no room');
      }
      const headers = new Headers(req.headers);
      headers.set('X-Room-Code', code);
      headers.set('X-Room-Expires', String(room.expires));
      headers.set('X-Name', name.text);
      headers.set('X-Slug', slug);
      // This browser's private key: the same name with the same key is the same
      // person on a new page, so they take over their old connection.
      const key = url.searchParams.get('k') ?? '';
      if (/^[A-Za-z0-9_-]{16,64}$/.test(key)) headers.set('X-Key', key); else headers.delete('X-Key');
      return env.CHAT.get(env.CHAT.idFromName(code)).fetch(new Request(req.url, { headers }));
    }
    case 'POST /api/q': {
      const origin = req.headers.get('Origin') ?? '';
      const allowed = SITE_ORIGINS.includes(origin) || (env.DEV === '1' && DEV_ORIGINS.includes(origin));
      if (!allowed) return fail(403, 'origin');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      if (typeof body.t === 'string' && body.t.trim().length > MAX_REQUEST) return fail(400, 'too long');
      const name = clean(body.t, MAX_REQUEST);
      const key = requestKey(name);
      if (key.length < 2) return fail(400, 'need a name');
      const note = clean(body.n, MAX_NOTE);
      await ensureSchema(db);
      const day = today();
      const s = await salt(db);
      const who = await visitor(req, s, day);
      const net = await network(req, s, day);
      const used = (await db.prepare('SELECT COUNT(*) AS n FROM requests WHERE net = ? AND day = ?').bind(net, day).first<number>('n')) ?? 0;
      if (used >= REQUESTS_PER_NETWORK_DAY) return json({ ok: true, dup: true });
      const r = await db
        .prepare('INSERT OR IGNORE INTO requests (key, name, note, visitor, net, day, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(key, name, note, who, net, day, new Date().toISOString())
        .run();
      return json(r.meta.changes > 0 ? { ok: true } : { ok: true, dup: true });
    }
    case 'GET /api/x': {
      if (!(await isAdmin(req, env))) return fail(401, 'key');
      await ensureSchema(db);
      return json(await adminStats(env, db, await slugs(env, req.url)));
    }
    case 'POST /api/x/resolve': {
      if (!(await isAdmin(req, env))) return fail(401, 'key');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      const action = typeof body.action === 'string' ? body.action : '';
      if (typeof body.m === 'string') {
        if (typeof body.p !== 'string' || !['added', 'dismissed'].includes(action)) return fail(400, 'need p, m and action');
        await ensureSchema(db);
        const r = await db.prepare('DELETE FROM drill_missed WHERE prompt = ? AND word = ?').bind(body.p, body.m).run();
        return json({ ok: true, resolved: r.meta.changes });
      }
      if (typeof body.c === 'string') {
        if (!ROOM_CODE.test(body.c) || !['closed', 'dismissed'].includes(action)) return fail(400, 'need c and action');
        await ensureSchema(db);
        const stamp = new Date().toISOString();
        const r = await db.prepare('UPDATE chat_reports SET resolved = ?, resolution = ? WHERE code = ? AND resolved IS NULL').bind(stamp, action, body.c).run();
        if (action === 'closed') {
          await db.prepare('UPDATE chat_rooms SET closed = ? WHERE code = ?').bind(stamp, body.c).run();
          if (env.CHAT) await env.CHAT.get(env.CHAT.idFromName(body.c)).fetch('https://room/close', { method: 'POST' });
        }
        return json({ ok: true, resolved: r.meta.changes });
      }
      if (typeof body.q === 'string') {
        if (!body.q || !['added', 'dismissed'].includes(action)) return fail(400, 'need q and action');
        await ensureSchema(db);
        const r = await db
          .prepare('UPDATE requests SET resolved = ?, resolution = ? WHERE key = ? AND resolved IS NULL')
          .bind(new Date().toISOString(), action, body.q)
          .run();
        return json({ ok: true, resolved: r.meta.changes });
      }
      const slug = typeof body.s === 'string' ? body.s : '';
      if (!slug || !['fixed', 'hidden', 'dismissed'].includes(action)) return fail(400, 'need s and action');
      await ensureSchema(db);
      const r = await db
        .prepare('UPDATE reports SET resolved = ?, resolution = ? WHERE slug = ? AND resolved IS NULL')
        .bind(new Date().toISOString(), action, slug)
        .run();
      return json({ ok: true, resolved: r.meta.changes });
    }
    default:
      return fail(405, 'method');
  }
}

export { ChatRoom };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await handle(req, env);
    } catch (e) {
      console.error(e); // shows in the Worker's logs
      return fail(500, 'error');
    }
  },
  // Daily: drop per-visit rows older than 60 days (all-time totals are kept)
  // and saved picks older than 30 days.
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    await env.DB.prepare('DELETE FROM opens WHERE day < ?').bind(daysAgo(KEEP_OPENS_DAYS)).run();
    await env.DB.prepare('DELETE FROM drill_done WHERE day < ?').bind(daysAgo(3)).run();
    await env.DB.prepare('DELETE FROM drill_scores WHERE day < ?').bind(daysAgo(KEEP_OPENS_DAYS)).run();
    await env.DB.prepare('DELETE FROM drill_missed WHERE day < ?').bind(daysAgo(KEEP_OPENS_DAYS)).run();
    await env.DB.prepare('DELETE FROM live WHERE seen < ?').bind(Math.floor(Date.now() / 60_000) - 60).run();
    await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'pick:%' AND k < ?").bind(`pick:${addDays(nyDay(), -30)}`).run();
    // Friend rooms: drop codes a week after they ended, and old join counts.
    // (Messages themselves live in each room and are deleted when it ends.)
    await env.DB.prepare('DELETE FROM chat_rooms WHERE expires < ?').bind(Date.now() - 7 * 86_400_000).run();
    // Handled room reports hold people's messages: drop them after 30 days (the privacy page says so).
    await env.DB.prepare('DELETE FROM chat_reports WHERE resolved IS NOT NULL AND resolved < ?').bind(new Date(Date.now() - 30 * 86_400_000).toISOString()).run();
    await env.DB.prepare('DELETE FROM chat_tries WHERE hour < ?').bind(hourNumber() - 24).run();
  },
} satisfies ExportedHandler<Env>;
