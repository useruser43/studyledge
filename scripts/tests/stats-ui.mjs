// Browser test of the Break Room features: opens count, Report broken, Daily pick,
// streak, Trending now, big tiles (scripts/tests/big-tiles.mjs tests them fully), Yours (recent + saved).
//   With the API:    npm run dev:api   (fresh state: rm -rf .wrangler/state first)
//                    node scripts/tests/stats-ui.mjs http://localhost:8787 api
//   Without the API: npx astro preview --port 4329
//                    node scripts/tests/stats-ui.mjs http://localhost:4329 static
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const [B, mode] = process.argv.slice(2);
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];
const SLUG = 'bloxorz';
let failed = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); if (!cond) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const localDay = (offset = 0) => { const d = new Date(Date.now() + offset * 86400000); return d.toLocaleDateString('en-CA'); };

const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e)));
const vis = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && !el.hidden && el.offsetParent !== null; }, sel);
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() ?? null, sel);
const bigSlugs = () => page.evaluate(() => [...document.querySelectorAll('[data-grid] > .tile--big')].map((c) => c.dataset.slug));
const rowSlugs = (sel) => page.evaluate((s) => [...document.querySelectorAll(`${s} .tile`)].map((c) => c.dataset.slug), sel);
const shelf = async () => { await page.goto(`${B}/${ROOM}/`, { waitUntil: 'load' }); await wait(2500); };

// Fresh visitor: shelf first.
await shelf();
const daily = await page.evaluate(() => document.querySelector('[data-daily]')?.dataset.slug);
ok('daily-shown', (await vis('[data-daily]')) && !!daily && (await text('[data-daily]')).includes('Daily pick'), String(daily));
ok('no-top-chip', !(await page.$('[data-top]')));
ok('big-tiles-6', (await bigSlugs()).length === 6 && !(await page.$('[data-toprow]')), JSON.stringify(await bigSlugs()));
ok('yours-hidden-fresh', !(await vis('[data-yours-wrap]')));
ok('no-streak-fresh', !/streak/i.test(await text('[data-daily]')));

// A 3-day streak that ended yesterday: opening any title today makes it 4.
await page.evaluate((y) => localStorage.setItem('sl-streak', JSON.stringify({ last: y, n: 3 })), localDay(-1));
await page.goto(`${B}/${ROOM}/${SLUG}/`, { waitUntil: 'load' });
await wait(2500);

if (mode === 'api') {
  ok('opens-shown', (await text('[data-opens]')) === '1 open', await text('[data-opens]'));
  ok('report-shown', (await vis('[data-report]')) && (await text('[data-report]')) === 'Report broken');
}
// Save (star) on the title page.
ok('save-shown', (await vis('[data-save]')) && (await text('[data-save]')).includes('Save'), await text('[data-save]'));
await page.click('[data-save]');
ok('save-toggles', (await text('[data-save]')).includes('Saved'), await text('[data-save]'));

if (mode === 'api') {
  await page.click('[data-report]');
  await page.type('[data-report-note]', 'black screen');
  await page.click('[data-report-send]');
  await wait(1500);
  const msg = await text('[data-report-status]');
  ok('report-thanks', msg === "Thanks, we'll take a look.", msg);
  await page.goto(page.url(), { waitUntil: 'load' }); // not reload(): a refresh goes to Google Classroom
  await wait(2500);
  ok('report-remembered', (await text('[data-report]')) === 'Reported');
}

// Open a second title so Yours has a saved one and a recent one.
await page.goto(`${B}/${ROOM}/2048/`, { waitUntil: 'load' });
await wait(1500);
await shelf();
ok('streak-4', /4-day streak/.test(await text('[data-daily]')), await text('[data-daily]'));
const yours = await rowSlugs('[data-yours]');
ok('yours-saved-first', (await vis('[data-yours-wrap]')) && yours[0] === SLUG && yours.includes('2048') && new Set(yours).size === yours.length, JSON.stringify(yours));
ok('saved-star-on-card', await page.evaluate((s) => !!document.querySelector(`[data-grid] .tile[data-slug="${s}"] .tile__star.is-saved`), SLUG));

// Opening the Daily pick marks it done.
await page.goto(`${B}/${ROOM}/${daily}/`, { waitUntil: 'load' });
await wait(1500);
await shelf();
ok('daily-opened-today', /Opened today/.test(await text('[data-daily]')), await text('[data-daily]'));

if (mode === 'api') {
  // One visitor only: below the threshold of 3, so the card says "Popular this week"
  // (or is hidden when this week's only titles are the Daily pick).
  const trend = (await vis('[data-trend]')) ? await text('[data-trend]') : null;
  ok('trend-popular', trend === null || /Popular this week/.test(trend), String(trend));
  // Three different people open one title: it goes live as Trending now.
  const hot = daily === 'qwop' ? '2048' : 'qwop';
  for (const ua of ['ui-a', 'ui-b', 'ui-c'])
    await fetch(`${B}/api/o`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: B, 'User-Agent': ua }, body: JSON.stringify({ s: hot }) });
  await shelf();
  const live = await text('[data-trend]');
  ok('trend-live', /Trending now/.test(live) && /3 opened in the last 4 hours/.test(live) && (await page.evaluate(() => document.querySelector('[data-trend]').classList.contains('is-live'))) && (await page.evaluate(() => document.querySelector('[data-trend]').dataset.slug)) === hot, live);
  ok('trend-pill', await page.evaluate((s) => !!document.querySelector(`[data-grid] .tile[data-slug="${s}"] .tile__trend`) && document.querySelectorAll('[data-grid] .tile__trend').length === 1, hot));
  // A few opens (under 10 this week) never make a title big with a rank.
  const big = await bigSlugs();
  ok('big-tiles-api', big.length === 6 && new Set(big).size === 6 && !(await page.$('[data-grid] .tile__rank')), JSON.stringify(big));
} else {
  ok('static-no-trend', !(await vis('[data-trend]')));
  ok('static-no-opens', !(await page.goto(`${B}/${ROOM}/${SLUG}/`, { waitUntil: 'load' }).then(() => wait(1500)).then(() => vis('[data-opens]'))));
}
// Request box: shown with the API only; a search with no results fills it in.
await shelf();
if (mode === 'api') {
  ok('request-visible', await vis('[data-request]'));
  await page.type('[data-search]', 'Zork Underground');
  await wait(300);
  const pre = await page.$eval('[data-request-name]', (e) => e.value);
  ok('request-prefill', pre === 'Zork Underground', pre);
  await page.click('[data-request-send]');
  await wait(1500);
  ok('request-sent', (await text('[data-request-status]'))?.startsWith('Thanks'), await text('[data-request-status]'));
  await page.$eval('[data-search]', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); });
  await page.type('[data-request-name]', 'bloxorz');
  await page.click('[data-request-send]');
  await wait(500);
  ok('request-already-here', (await text('[data-request-status]'))?.startsWith('Already here'), await text('[data-request-status]'));
  await page.screenshot({ path: process.env.SHOT ?? '/tmp/request-box.png' });
} else {
  ok('request-hidden-static', !(await vis('[data-request]')));
}
// Live counter in the top bar: shown with the API, hidden without it.
if (mode === 'api') {
  const live = await text('[data-live]');
  ok('live-count', (await vis('[data-live]')) && /^\d+ here now$/.test(live || ''), live);
  await page.screenshot({ path: process.env.LIVESHOT ?? '/tmp/live.png', clip: { x: 0, y: 0, width: 1280, height: 120 } });
} else {
  ok('live-hidden-static', !(await vis('[data-live]')));
}
ok('no-page-errors', errors.length === 0, JSON.stringify(errors.slice(0, 3)));
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
