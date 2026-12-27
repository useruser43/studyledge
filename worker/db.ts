// Database helpers for the stats Worker. Tables are created on first use
// (CREATE ... IF NOT EXISTS), so a new or empty D1 database just works.

export interface Env {
  DB?: D1Database;
  ASSETS: Fetcher;
  ADMIN_KEY_SHA256?: string;
  CHAT?: DurableObjectNamespace;
  DEV?: string;
  /** Tests only: 'off' recounts shared results every time. */
  SHARED?: string;
}

let ready: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= db
    .batch([
      db.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS opens (slug TEXT NOT NULL, visitor TEXT NOT NULL, hour INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (slug, visitor, hour))'),
      db.prepare('CREATE INDEX IF NOT EXISTS opens_day ON opens (day)'),
      db.prepare('CREATE TABLE IF NOT EXISTS open_totals (slug TEXT PRIMARY KEY, n INTEGER NOT NULL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, slug TEXT NOT NULL, visitor TEXT NOT NULL, day TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', created TEXT NOT NULL, resolved TEXT, resolution TEXT, UNIQUE (slug, visitor, day))'),
      // Title requests (added 2026-12-13). key = the name lowercased with only letters and digits, for grouping.
      db.prepare('CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY, key TEXT NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', visitor TEXT NOT NULL, net TEXT NOT NULL, day TEXT NOT NULL, created TEXT NOT NULL, resolved TEXT, resolution TEXT, UNIQUE (key, visitor))'),
      db.prepare('CREATE INDEX IF NOT EXISTS requests_net ON requests (net, day)'),
      // Live counter (added 2026-12-14): one row per visitor, seen = minute number of the last heartbeat.
      db.prepare('CREATE TABLE IF NOT EXISTS live (visitor TEXT PRIMARY KEY, net TEXT NOT NULL, seen INTEGER NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS live_seen ON live (seen)'),
      // Thumbs up/down (added 2026-12-14): v = 1 or -1, one per visitor id (which changes daily).
      db.prepare('CREATE TABLE IF NOT EXISTS votes (slug TEXT NOT NULL, visitor TEXT NOT NULL, net TEXT NOT NULL, day TEXT NOT NULL, v INTEGER NOT NULL, PRIMARY KEY (slug, visitor))'),
      db.prepare('CREATE INDEX IF NOT EXISTS votes_net ON votes (slug, net)'),
      // Friend rooms (added 2026-12-14): codes, join attempts per network, and reports (message snapshots).
      db.prepare('CREATE TABLE IF NOT EXISTS chat_rooms (code TEXT PRIMARY KEY, net TEXT NOT NULL, day TEXT NOT NULL, created TEXT NOT NULL, expires INTEGER NOT NULL, closed TEXT)'),
      db.prepare('CREATE INDEX IF NOT EXISTS chat_rooms_net ON chat_rooms (net, day)'),
      db.prepare('CREATE TABLE IF NOT EXISTS chat_tries (net TEXT NOT NULL, hour INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (net, hour))'),
      db.prepare('CREATE TABLE IF NOT EXISTS chat_reports (id INTEGER PRIMARY KEY, code TEXT NOT NULL, reporter TEXT NOT NULL, created TEXT NOT NULL, lines TEXT NOT NULL, resolved TEXT, resolution TEXT)'),
      // Drillion (added 2026-12-21): who finished the daily (once each), how many people got each
      // score (so a comparison reads a few rows, not everyone's), and answers people think should count.
      db.prepare('CREATE TABLE IF NOT EXISTS drill_done (day TEXT NOT NULL, visitor TEXT NOT NULL, net TEXT NOT NULL, PRIMARY KEY (day, visitor))'),
      db.prepare('CREATE INDEX IF NOT EXISTS drill_done_net ON drill_done (day, net)'),
      db.prepare('CREATE TABLE IF NOT EXISTS drill_scores (day TEXT NOT NULL, v INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, v))'),
      db.prepare('CREATE TABLE IF NOT EXISTS drill_missed (prompt TEXT NOT NULL, word TEXT NOT NULL, visitor TEXT NOT NULL, net TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (prompt, word, visitor))'),
      db.prepare('CREATE INDEX IF NOT EXISTS drill_missed_net ON drill_missed (day, net)'),
    ])
    // Added 2026-12-13: a per-day network id (see network()), so one machine
    // posing as many browsers can't outweigh real people. Older rows have none.
    .then(async () => {
      for (const table of ['opens', 'reports']) {
        try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN net TEXT`).run(); } catch {} // already there
      }
      await db.batch([
        db.prepare('CREATE INDEX IF NOT EXISTS opens_net ON opens (net, hour)'),
        // Added 2026-12-27: the counts read only the days or hours asked for,
        // from the index alone, instead of the whole table.
        db.prepare('CREATE INDEX IF NOT EXISTS opens_day_slug ON opens (day, slug)'),
        db.prepare('CREATE INDEX IF NOT EXISTS opens_hour ON opens (hour, slug, visitor)'),
        db.prepare('CREATE INDEX IF NOT EXISTS reports_net ON reports (net, day)'),
      ]);
    })
    .catch((e) => { ready = null; throw e; });
  return ready;
}

/** A result everyone shares, saved in meta and recounted at most every ttl
 *  seconds. Without this every visitor recounts thousands of rows, which used
 *  up D1's free 5 million row reads a day and took the whole API down
 *  (2026-12-18). One request recounts; the rest get the saved copy meanwhile. */
export async function shared<T>(env: Env, db: D1Database, key: string, ttl: number, count: () => Promise<T>): Promise<T> {
  if (env.SHARED === 'off') return count();
  const now = Date.now();
  const raw = await db.prepare('SELECT v FROM meta WHERE k = ?').bind(`shared:${key}`).first<string>('v');
  const saved = raw ? (JSON.parse(raw) as { at: number; data: T }) : null;
  if (saved && now - saved.at < ttl * 1000) return saved.data;
  if (saved) {
    // A claim expires after 30 s, in case the request holding it died.
    const claim = await db
      .prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(v AS INTEGER) < ?')
      .bind(`claim:${key}`, String(now), now - Math.min(ttl, 30) * 1000)
      .run();
    if (claim.meta.changes === 0) return saved.data;
  }
  const data = await count();
  await db
    .prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
    .bind(`shared:${key}`, JSON.stringify({ at: now, data }))
    .run();
  return data;
}

// A random salt kept in the database, so visitor hashes can't be reversed by
// trying every IP address (the repo is public, so it can't live in the code).
let saltCache: string | null = null;
export async function salt(db: D1Database): Promise<string> {
  if (saltCache) return saltCache;
  const fresh = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await db.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (\'salt\', ?)').bind(fresh).run();
  saltCache = (await db.prepare('SELECT v FROM meta WHERE k = \'salt\'').first<string>('v')) ?? fresh;
  return saltCache;
}

export async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const today = (now = new Date()) => now.toISOString().slice(0, 10);
export const hourNumber = (now = new Date()) => Math.floor(now.getTime() / 3_600_000);

/** Anonymous network id: the visitor's internet address, hashed with the salt
 *  and the day. Many people can share one (a school); one person changing
 *  browser names can't make more. Holds no IP. */
export async function network(req: Request, s: string, day: string): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For') ?? 'local';
  return (await sha256(`net|${s}|${day}|${ip}`)).slice(0, 32);
}

/** Anonymous visitor id: changes every day, holds no IP. */
export async function visitor(req: Request, s: string, day: string): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For') ?? 'local';
  const ua = req.headers.get('User-Agent') ?? '';
  return (await sha256(`${s}|${day}|${ip}|${ua}`)).slice(0, 32);
}
