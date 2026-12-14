// Stats Worker: handles /api/* only (wrangler.jsonc run_worker_first); every
// other request is a static file from dist/.
//
//   POST /api/o            {s}          count an open (once per visitor, title, hour) → {ok, total}
//   POST /api/r            {s, n?}      report a problem (once per visitor, title, day)
//   POST /api/q            {t, n?}      request a title by name (once per visitor and name); owner-only list
//   POST /api/h            {}           live heartbeat from an open Break Room page (every 2 min) → {ok, live}
//   GET  /api/t                         top this week, trending (people, last 4 hours), all-time totals,
//                                       and today's pick {s, kind: 'rise' | 'rotation'} (see pick.ts)
//   GET  /api/x            (admin)      full stats for the weekly briefing
//   POST /api/x/resolve    (admin) {s, action}   mark a title's open reports handled
//                          (admin) {q, action}   mark a request handled (q = its key; action added | dismissed)
//
// Only Break Room pages call these. Admin calls need "Authorization: Bearer <key>";
// only the key's SHA-256 is stored here (ADMIN_KEY_SHA256 in wrangler.jsonc).
import { room } from '../src/data/room';
import { type Env, ensureSchema, salt, sha256, today, hourNumber, visitor, network } from './db';
import { dailyOrder } from '../src/data/daily-picks';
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
const RISE_PEOPLE_PER_NETWORK = 2;

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...extra },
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
  slugCache = { at: Date.now(), set };
  return set;
}

async function readBody(req: Request): Promise<{ s?: unknown; n?: unknown; t?: unknown; q?: unknown; action?: unknown } | Response> {
  if (!(req.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return fail(415, 'json only');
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
    .prepare('SELECT slug, COUNT(*) AS n FROM opens WHERE day >= ? GROUP BY slug ORDER BY n DESC, slug LIMIT ?')
    .bind(daysAgo(6), TOP_N)
    .all<{ slug: string; n: number }>();
  const totals = await db.prepare('SELECT slug, n FROM open_totals').all<{ slug: string; n: number }>();
  const now = await db
    .prepare('SELECT slug, COUNT(DISTINCT visitor) AS n FROM opens WHERE hour > ? GROUP BY slug ORDER BY n DESC, slug LIMIT 24')
    .bind(hourNumber() - TRENDING_HOURS)
    .all<{ slug: string; n: number }>();
  return {
    week: week.results.map((r) => [r.slug, r.n]),
    now: now.results.map((r) => [r.slug, r.n]),
    total: Object.fromEntries(totals.results.map((r) => [r.slug, r.n])),
  };
}

async function adminStats(db: D1Database, all: Set<string>) {
  const count = async (from: string, to: string) =>
    (await db.prepare('SELECT COUNT(*) AS n FROM opens WHERE day >= ? AND day <= ?').bind(from, to).first<number>('n')) ?? 0;
  const week = await count(daysAgo(6), today());
  const prevWeek = await count(daysAgo(13), daysAgo(7));
  const total = (await db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM open_totals').first<number>('n')) ?? 0;

  const bySlug: Record<string, { week: number; total: number }> = {};
  for (const r of (await db.prepare('SELECT slug, n FROM open_totals').all<{ slug: string; n: number }>()).results)
    bySlug[r.slug] = { week: 0, total: r.n };
  for (const r of (await db.prepare('SELECT slug, COUNT(*) AS n FROM opens WHERE day >= ? GROUP BY slug').bind(daysAgo(6)).all<{ slug: string; n: number }>()).results)
    (bySlug[r.slug] ??= { week: 0, total: 0 }).week = r.n;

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

  const opened30 = new Set((await db.prepare('SELECT DISTINCT slug FROM opens WHERE day >= ?').bind(daysAgo(29)).all<{ slug: string }>()).results.map((r) => r.slug));
  const unopened30 = [...all].filter((s) => !opened30.has(s)).sort();

  const requests = await requestList(db);
  return { generated: new Date().toISOString(), opens: { week, prevWeek, total, bySlug }, reports, broken, unopened30, requests };
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const route = `${req.method} ${url.pathname.replace(/\/+$/, '')}`;
  const known = ['/api/o', '/api/r', '/api/q', '/api/h', '/api/t', '/api/x', '/api/x/resolve'];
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
        return json({ ...(await top(db)), pick }, 200, { 'Cache-Control': 'public, max-age=60' });
      } catch {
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
        return json({ ok: true, total });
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
      const live = (await db
        .prepare('SELECT COALESCE(SUM(MIN(n, ?)), 0) AS n FROM (SELECT COUNT(*) AS n FROM live WHERE seen > ? GROUP BY net)')
        .bind(LIVE_PER_NETWORK, minute - LIVE_MINUTES)
        .first<number>('n')) ?? 0;
      return json({ ok: true, live });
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
      return json(await adminStats(db, await slugs(env, req.url)));
    }
    case 'POST /api/x/resolve': {
      if (!(await isAdmin(req, env))) return fail(401, 'key');
      const body = await readBody(req);
      if (body instanceof Response) return body;
      const action = typeof body.action === 'string' ? body.action : '';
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await handle(req, env);
    } catch {
      return fail(500, 'error');
    }
  },
  // Daily: drop per-visit rows older than 60 days (all-time totals are kept)
  // and saved picks older than 30 days.
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    await env.DB.prepare('DELETE FROM opens WHERE day < ?').bind(daysAgo(KEEP_OPENS_DAYS)).run();
    await env.DB.prepare('DELETE FROM live WHERE seen < ?').bind(Math.floor(Date.now() / 60_000) - 60).run();
    await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'pick:%' AND k < ?").bind(`pick:${addDays(nyDay(), -30)}`).run();
  },
} satisfies ExportedHandler<Env>;
