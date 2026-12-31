// Browser test of the built site (served under /studyledge/ like GitHub Pages).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
// The secret room's address, read from src/data/room.ts.
const ROOM = fs.readFileSync(new URL('../../src/data/room.ts', import.meta.url), 'utf8').match(/room = '([0-9a-f]+)'/)[1];

const ROOT = process.argv[2];             // folder containing studyledge/
const ORIGIN = 'http://localhost:8088';
const B = ORIGIN + '/studyledge';
const problems = [];
const inTitles = [];
const note = (where, what) => { problems.push(`${where}: ${what}`); };

const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' },
  browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true,
  args: ['--no-remote'],
});

async function openPage(width = 1366, height = 900) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  // Ours = this site's pages. Errors inside titles (other people's code, on
  // files.studyledge.com) are listed apart. There's no stats API here, so /api fails.
  const add = (url, what) => (String(url).startsWith(ORIGIN) ? note(page.url(), what) : inTitles.push(`${page.url().replace(B, '')}: ${what}`));
  const api = (u) => u.startsWith(ORIGIN + '/api/');
  page.on('console', (m) => { const u = m.location()?.url || ''; if (m.type() === 'error' && !api(u) && !/\/api\//.test(m.text())) add(u, 'console error: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => add((String(e.stack || '').match(/https?:\/\/[^\s)]+/) || [''])[0], 'JS exception: ' + String(e.message || e).slice(0, 200)));
  page.on('requestfailed', (q) => q.failure()?.errorText === 'NS_BINDING_ABORTED' || api(q.url()) || add(q.url(), 'request failed: ' + q.url().replace(ORIGIN, '') + ' ' + (q.failure()?.errorText || '')));
  page.on('response', (q) => { if (q.status() >= 400 && !api(q.url())) add(q.url(), `HTTP ${q.status()} ${q.url().replace(ORIGIN, '')}`); });
  return page;
}

// 1. Every page loads with no errors (title pages include the viewer frame + Ruffle).
const slugs = fs.readdirSync(`${ROOT}/studyledge/${ROOM}`).filter((s) => s !== "index.html");
const paths = ['/', `/${ROOM}/`, '/about/', '/privacy/', '/terms/', '/contact/', ...slugs.map((s) => `/${ROOM}/${s}/`)];
let n = 0;
const queue = [...paths];
// Four tabs at a time. Flash titles must start Ruffle; HTML5 titles must load from the files address.
await Promise.all(Array.from({ length: 4 }, async () => {
  const tab = await openPage();
  for (let p; (p = queue.shift()); n++) {
    await tab.goto(B + p, { waitUntil: 'load', timeout: 60000 }).catch((e) => note(p, 'load failed ' + e.message));
    if (!p.startsWith(`/${ROOM}/`) || p === `/${ROOM}/`) continue;
    const src = await tab.$eval('iframe[data-frame]', (f) => f.src).catch(() => '');
    const ok = src.startsWith('https://files.studyledge.com/apps/')
      ? tab.frames().some((f) => f.url().startsWith('https://files.studyledge.com/apps/'))
      : await tab.waitForFunction(() => !!document.querySelector('iframe[data-frame]').contentDocument?.querySelector('ruffle-player'), { timeout: 20000 }).then(() => true, () => false);
    if (!ok) note(p, 'the title did not start in its frame');
  }
  await tab.close();
}));
const page = await openPage();
console.log(`pages loaded: ${n}`);

// 2. Break Room interactions.
await page.goto(B + `/${ROOM}/`, { waitUntil: 'load' });
const visible = () => page.$$eval('[data-grid] .tile', (t) => t.filter((x) => !x.hidden).length);
const total = await visible();
await page.type('[data-search]', 'bloons');
const bloons = await visible();
await page.$eval('[data-search]', (i) => { i.value = 'zzzzqq'; i.dispatchEvent(new Event('input')); });
const none = await visible();
const emptyShown = await page.$eval('[data-empty]', (e) => !e.hidden);
await page.$eval('[data-search]', (i) => { i.value = '<img src=x onerror=alert(1)>'; i.dispatchEvent(new Event('input')); });
const xssSafe = await page.$$eval('img[src="x"]', (a) => a.length === 0);
await page.$eval('[data-search]', (i) => { i.value = ''; i.dispatchEvent(new Event('input')); });
await page.click('.chip[data-category="Puzzle"]');
const puzzle = await visible();
const puzzleOnly = await page.$$eval('[data-grid] .tile', (t) => t.filter((x) => !x.hidden).every((x) => x.dataset.category === 'Puzzle'));
await page.click('.chip[data-category=""]');
await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('/');
const slashFocus = await page.evaluate(() => document.activeElement?.matches('[data-search]'));
const allImgsLoaded = await page.evaluate(async () => {
  const imgs = [...document.querySelectorAll('.tile__img')];
  imgs.forEach((i) => (i.loading = 'eager'));
  await Promise.all(imgs.map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
  return imgs.filter((i) => !i.naturalWidth).map((i) => i.src);
});
await Promise.all([page.waitForNavigation(), page.click('[data-random]')]);
const randomUrl = page.url();
console.log({ total, bloons, none, emptyShown, xssSafe, puzzle, puzzleOnly, slashFocus, brokenCardImages: allImgsLoaded.length, randomUrl: randomUrl.replace(B, '') });
if (!(bloons > 0 && bloons < total && none === 0 && emptyShown && xssSafe && puzzleOnly && slashFocus && !allImgsLoaded.length && new RegExp(`/${ROOM}/[a-z0-9-]+/$`).test(randomUrl))) note(`/${ROOM}/`, 'interaction check failed');

// 3. Theme toggle persists.
await page.click('[data-theme-toggle]');
await page.goto(page.url(), { waitUntil: 'load' }); // not reload(): a refresh goes to Google Classroom
const light = await page.evaluate(() => document.documentElement.dataset.theme);
await page.click('[data-theme-toggle]');
console.log({ themeAfterReload: light });
if (light !== 'light') note('theme', 'light mode not remembered');

// 4. Viewer rejects bad input.
for (const q of ['../../index.html', '..%2F..%2Fabout%2Findex.html', 'x.swf%22%3E%3Cscript%3Ealert(1)%3C/script%3E', 'javascript:alert(1)', '', 'nope.swf']) {
  await page.goto(`${B}/flash/index.html?swf=${q}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('.error, ruffle-player'), { timeout: 15000 }).catch(() => {});
  const state = await page.evaluate(() => document.querySelector('.error')?.textContent || (document.querySelector('ruffle-player') ? 'ruffle' : 'other'));
  console.log('viewer', JSON.stringify(q), '->', state);
}
problems.splice(0, problems.length, ...problems.filter((p) => !p.includes('nope.swf')));  // expected 404 for the fake file

// 5. No sideways scrolling at common widths.
for (const w of [320, 375, 390, 768, 1024, 1366, 1920]) {
  const pg = await openPage(w, 800);
  for (const p of ['/', `/${ROOM}/`, `/${ROOM}/bloxorz/`, '/privacy/']) {
    await pg.goto(B + p, { waitUntil: 'load' });
    const over = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) note(`${p} @${w}px`, `page is ${over}px wider than the screen`);
  }
  await pg.close();
}

await browser.close();
console.log(`\nproblems: ${problems.length}`);
for (const p of [...new Set(problems)].slice(0, 60)) console.log(' -', p);
console.log(`\ninside titles (other people's code): ${new Set(inTitles).size}`);
for (const p of [...new Set(inTitles)].slice(0, 60)) console.log(' -', p);
process.exit(problems.length ? 1 : 0);
