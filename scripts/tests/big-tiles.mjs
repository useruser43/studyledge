// Browser test of the shelf's big tiles (2026-12-15): this week's 6 most-opened
// titles as 2x2 tiles, zig-zagging down the left and right edges.
//   local Worker on a fresh database (rm -rf .wrangler/state, then wrangler dev --local --port 8787)
//   node scripts/tests/big-tiles.mjs http://localhost:8787 [shot dir]
// It seeds the local database itself: slope 40 opens, moto-x3m 25,
// drift-boss 12, 2048 5 (under the 10-open minimum).
// Every request that isn't to the local test server is blocked (no real ads).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [B, SHOTS] = process.argv.slice(2);
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
let failed = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); if (!cond) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Seed this week's opens in the local database (only when it has none yet).
if (!(await (await fetch(`${B}/api/t`)).json()).week.length) {
  const hour = Math.floor(Date.now() / 3_600_000), day = new Date().toISOString().slice(0, 10);
  const rows = [['slope', 40], ['moto-x3m', 25], ['drift-boss', 12], ['2048', 5]].flatMap(([s, n]) => Array.from({ length: n }, (_, i) => `('${s}','t-${s}-${i}',${hour - i},'${day}')`));
  const sql = path.join(os.tmpdir(), 'big-tiles-seed.sql');
  fs.writeFileSync(sql, `INSERT INTO opens (slug, visitor, hour, day) VALUES ${rows.join(',')};`);
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'studyledge', '--local', ...(process.env.PERSIST_TO ? ['--persist-to', process.env.PERSIST_TO] : []), '--file', sql], { stdio: 'ignore' });
}
const week = (await (await fetch(`${B}/api/t`)).json()).week;
if (week[0]?.[0] !== 'slope' || week[0][1] !== 40) { console.log('needs a fresh local database (this week already has other opens):', JSON.stringify(week.slice(0, 4))); process.exit(1); }

const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const errors = [];

// Everything the checks need, measured in the page.
const measure = (page) => page.evaluate(() => {
  const grid = document.querySelector('[data-grid]');
  const g = grid.getBoundingClientRect();
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY, w: r.width, h: r.height }; };
  const small = [...grid.querySelectorAll(':scope > .tile:not(.tile--big)')].filter((t) => t.offsetParent).map(box);
  const big = [...grid.querySelectorAll(':scope > .tile--big')].map((t) => ({
    slug: t.dataset.slug, k: Number(t.dataset.big), rank: t.querySelector('.tile__rank')?.textContent ?? null,
    src: t.querySelector('.tile__img').getAttribute('src'), pic: box(t.querySelector('.tile__pic')), ...box(t),
  })).sort((a, b) => a.k - b.k);
  return { g: { l: g.left, r: g.right, b: g.bottom + scrollY }, small, big, topRow: /Top this week/.test(document.body.textContent) };
});

for (const [label, width, height] of [['laptop', 1366, 800], ['wide', 1920, 1080], ['phone', 390, 844]]) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().startsWith(B) ? r.continue() : r.abort()));
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message || e}`));
  await page.goto(`${B}/${ROOM}/`, { waitUntil: 'load' });
  await wait(2500);
  const m = await measure(page);
  ok(`${label}: six big tiles`, m.big.length === 6, String(m.big.length));
  ok(`${label}: top three by opens, with rank`, m.big[0]?.slug === 'slope' && m.big[0].rank === '#1 this week · 40 opens' && m.big[1]?.slug === 'moto-x3m' && m.big[2]?.slug === 'drift-boss' && /#3 this week · 12 opens/.test(m.big[2].rank ?? ''), JSON.stringify(m.big.map((b) => [b.slug, b.rank])));
  ok(`${label}: under 10 opens isn't big; fillers have no rank`, !m.big.some((b) => b.slug === '2048' && b.rank) && m.big.slice(3).every((b) => b.rank === null), JSON.stringify(m.big.map((b) => [b.slug, b.rank])));
  ok(`${label}: sharp icons`, m.big.every((b) => b.src.includes('/icons/big/')));
  const tile = m.small[0];
  ok(`${label}: 2x2 size`, m.big.every((b) => Math.abs(b.pic.w - b.pic.h) < 2 && b.h > b.pic.h + 15 && b.w > tile.w * 2 && b.w < tile.w * 2 + 30), JSON.stringify({ big: m.big[0] && [m.big[0].w, m.big[0].h], small: [tile.w, tile.h] }));
  ok(`${label}: zig-zag on the edges`, m.big.every((b) => (b.k % 2 === 0 ? Math.abs(b.l - m.g.l) < 2 : Math.abs(b.r - m.g.r) < 2)), JSON.stringify(m.big.map((b) => [b.k, Math.round(b.l - m.g.l), Math.round(m.g.r - b.r)])));
  ok(`${label}: going down the shelf`, m.big.every((b, i) => i === 0 || b.t > m.big[i - 1].t) && m.big[0].t - m.small[0].t < 5, JSON.stringify(m.big.map((b) => Math.round(b.t))));
  ok(`${label}: last one inside the shelf`, m.big[5].b <= m.g.b + 1);
  const overlap = m.small.filter((s) => m.big.some((b) => s.l < b.r - 1 && s.r > b.l + 1 && s.t < b.b - 1 && s.b > b.t + 1));
  ok(`${label}: nothing underneath`, overlap.length === 0, String(overlap.length));
  ok(`${label}: no Top this week row`, !m.topRow);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/big-${label}.png`, fullPage: false });

  // Searching or picking a category: back to normal size.
  await page.type('[data-search]', 'slope');
  await wait(400);
  const s = await page.evaluate(() => { const t = document.querySelector('[data-grid] .tile[data-slug="slope"]'); const r = t.getBoundingClientRect(); return { w: r.width, rank: getComputedStyle(t.querySelector('.tile__rank')).display }; });
  ok(`${label}: normal size while searching`, Math.abs(s.w - tile.w) < 2 && s.rank === 'none', JSON.stringify({ ...s, small: tile.w }));
  await page.$eval('[data-search]', (el) => { el.value = ''; el.dispatchEvent(new Event('input')); });
  await wait(400);
  ok(`${label}: big again after clearing`, (await measure(page)).big[0].w > tile.w * 2);

  // A big title in the Yours row stays small there.
  if (label === 'laptop') {
    await page.evaluate(() => window.SL.toggleSaved('slope'));
    await page.goto(page.url(), { waitUntil: 'load' }); // not reload(): a refresh goes to Google Classroom
    await wait(2500);
    const y = await page.evaluate(() => { const t = document.querySelector('[data-yours] .tile[data-slug="slope"]'); return t ? { w: t.getBoundingClientRect().width, rank: t.querySelector('.tile__rank') ? getComputedStyle(t.querySelector('.tile__rank')).display : 'none' } : null; });
    ok('yours-row copy stays small', y && y.w < 150 && y.rank === 'none', JSON.stringify(y));
  }
  await ctx.close();
}

// No stats (API refuses): the favorites stay big, without a rank, and nothing moves.
{
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', (r) => (r.url().includes('/api/t') ? r.respond({ status: 503, body: 'down' }) : r.url().startsWith(B) ? r.continue() : r.abort()));
  await page.goto(`${B}/${ROOM}/`, { waitUntil: 'load' });
  const first = await measure(page);
  await wait(2500);
  const later = await measure(page);
  ok('no stats: favorites big, no rank', later.big.length === 6 && later.big.every((b) => b.rank === null));
  ok('no stats: nothing moved', JSON.stringify(first.big.map((b) => [b.slug, Math.round(b.t), Math.round(b.l)])) === JSON.stringify(later.big.map((b) => [b.slug, Math.round(b.t), Math.round(b.l)])));
  await ctx.close();
}

ok('no page errors', errors.length === 0, JSON.stringify(errors.slice(0, 5)));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
