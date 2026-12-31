// Monetag placement and safety, with stand-in ad scripts: no real ad is ever requested (that would be fake traffic).
//   local Worker as in api.mjs, then: node scripts/tests/ads.mjs http://localhost:8787 [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [B, SHOTS] = process.argv.slice(2);
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const ROOM = read('src/data/room.ts').match(/room = '([0-9a-f]+)'/)[1];
const VIG = 'https://n6wxm.com/vignette.min.js', IPP = 'https://nap5k.com/tag.min.js';
let failed = 0;
const ok = (n, c, i = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + i}`); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const fake = (k, css) => `(window.__${k} = (window.__${k} || []).concat(document.currentScript.dataset.zone)); { const d = document.createElement('div'); d.className = 'stand-in'; d.textContent = 'Stand-in: ${k} ad  ×'; d.style.cssText = 'position:fixed;z-index:2147483647;background:#fff;color:#111;border-radius:10px;padding:18px;font:16px sans-serif;box-shadow:0 4px 24px #0009;${css}'; document.body.append(d); }`;
async function visitor(width = 1366, height = 768, zone = 'America/New_York') {
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setViewport({ width, height });
  await p.setRequestInterception(true);
  p.outside = [];
  p.on('request', async (r) => {
    const u = r.url();
    if (u === VIG) return r.respond({ status: 200, contentType: 'text/javascript', body: fake('vignette', 'top:35%;left:50%;transform:translateX(-50%);width:300px;height:150px;') });
    if (u === IPP) return r.respond({ status: 200, contentType: 'text/javascript', body: fake('push', 'top:12px;right:12px;width:280px;') });
    if (u.startsWith(B) && r.isNavigationRequest() && r.frame() === p.mainFrame()) {
      const res = await fetch(u);
      const html = (await res.text()).replace('"enabledHosts":["studyledge.com"', '"enabledHosts":["localhost"')
        .replace('<head>', `<head><script>{ const o = Intl.DateTimeFormat.prototype.resolvedOptions; Intl.DateTimeFormat.prototype.resolvedOptions = function () { return { ...o.call(this), timeZone: '${zone}' }; }; }</script>`);
      return r.respond({ status: res.status, contentType: 'text/html; charset=utf-8', body: html });
    }
    if (u.startsWith(B) || u.startsWith(B.replace('http', 'ws'))) return r.continue();
    p.outside.push(u); return r.abort();
  });
  return p;
}
const go = async (p, path) => { await p.goto(`${B}/${path}`, { waitUntil: 'load' }); await wait(900); };
// Pretends the last ads were n minutes ago.
const age = (p, n) => p.evaluate((n) => { for (const z of ['12614536', '12614537']) localStorage.setItem('sl-ad-' + z, String(Date.now() - n * 60000)); }, n);
const st = (p) => p.evaluate(() => {
  const s = document.querySelector('[data-promo-sticky]'), v = document.querySelector('.viewer-frame');
  const r = s && !s.hidden ? s.getBoundingClientRect() : null, f = v?.getBoundingClientRect(), x = s?.querySelector('button').getBoundingClientRect();
  return { vignette: window.__vignette || [], push: window.__push || [], sticky: !!r, inline: [...document.querySelectorAll('[data-promo]')].filter((e) => !e.hidden).length,
    clear: !r || !f || f.bottom <= r.top + 1, x: r && [x.width, x.height, x.right <= innerWidth && x.bottom <= innerHeight], wide: document.documentElement.scrollWidth > innerWidth };
});
const shot = (p, n) => SHOTS && p.screenshot({ path: `${SHOTS}/ads-${n}.png` });
const J = JSON.stringify;

for (const [label, w, h] of [['laptop', 1366, 768], ['phone', 390, 800]]) {
  const p = await visitor(w, h);
  for (const path of ['', 'privacy/', 'about/']) { await go(p, path); ok(`${label}: no ads on public /${path}`, !(await p.evaluate(() => /n6wxm|nap5k|uplcm/.test(document.documentElement.outerHTML)))); }
  await go(p, `${ROOM}/`);
  let s = await st(p);
  ok(`${label} shelf opens calm: push only`, s.push.join() === '12614537' && !s.vignette.length && !s.sticky, J(s));
  await p.evaluate(() => scrollTo(0, 900)); await wait(700);
  s = await st(p);
  ok(`${label} shelf after scrolling: vignette once, sticky, grid banner`, s.vignette.join() === '12614536' && s.push.length === 1 && s.sticky && s.inline === 1, J(s));
  ok(`${label} sticky × is big and on screen`, s.x[0] >= 40 && s.x[1] >= 40 && s.x[2], J(s.x));
  ok(`${label} shelf: no sideways scroll`, !s.wide);
  await shot(p, `${label}-shelf`);
  await p.evaluate(() => document.querySelectorAll('.stand-in').forEach((e) => e.remove()));
  await p.evaluate(() => document.querySelector('.promo--grid').scrollIntoView({ block: 'center' })); await shot(p, `${label}-grid`);
  await go(p, `${ROOM}/drift-boss/`);
  s = await st(p);
  ok(`${label} next page straight after: no new push`, !s.push.length && s.sticky, J(s));
  await go(p, `${ROOM}/`); await p.evaluate(() => scrollTo(0, 900)); await wait(500);
  s = await st(p);
  ok(`${label} shelf again straight after: no new ads`, !s.push.length && !s.vignette.length, J(s));
  await age(p, 6); await go(p, `${ROOM}/bloxorz/`);
  s = await st(p);
  ok(`${label} title: push, sticky, no vignette`, s.push.length === 1 && s.sticky && !s.vignette.length && s.inline === 1, J(s));
  ok(`${label} title: sticky never covers the title`, s.clear);
  ok(`${label} title: no sideways scroll`, !s.wide);
  await shot(p, `${label}-title`);
  await age(p, 6); await go(p, `${ROOM}/`);
  s = await st(p);
  ok(`${label} after 6 minutes: push but no vignette`, s.push.length === 1 && !s.vignette.length, J(s));
  await age(p, 11); await go(p, `${ROOM}/slope/`); await go(p, `${ROOM}/`);
  ok(`${label} after 11 minutes, back from a title: vignette at once`, (await st(p)).vignette.length === 1);
  await p.click('.promo__close'); await go(p, `${ROOM}/slope/`);
  ok(`${label} × hides the sticky for the visit`, !(await st(p)).sticky);
  ok(`${label} link is labelled and safe`, await p.evaluate(() => [...document.querySelectorAll('.promo')].every((e) => /Advertisement/.test(e.textContent) && e.querySelector('a').rel.includes('sponsored') && e.querySelector('a').rel.includes('noopener'))));
  if (label === 'laptop') {
    const sw = await p.evaluate(() => navigator.serviceWorker.register('/sw.js').then(() => 'registered', (e) => 'blocked: ' + e.name));
    ok('push notifications file cannot be turned on', sw.startsWith('blocked'), sw);
  }
}
{ const p = await visitor(1366, 768, 'Europe/Paris'); await go(p, `${ROOM}/slope/`); const s = await st(p); ok('Europe: no ads', !s.push.length && !s.sticky && !s.inline, J(s)); }
{
  const p = await visitor(); await go(p, `${ROOM}/slope/`); await p.waitForSelector('.friends-btn');
  await p.evaluate(() => document.querySelectorAll('.stand-in').forEach((e) => e.remove()));
  await p.click('.friends-btn');
  ok('room: reload notice shown', await p.$eval('[data-f-reload]', (e) => !e.hidden));
  await p.type('[data-f-name]', 'Sam'); await p.click('[data-f-new]');
  let inside = false;
  for (let i = 0; i < 100 && !inside; i++) { await wait(200); inside = await p.evaluate(() => /\(you\)/.test(document.querySelector('[data-f-people]')?.textContent || '')).catch(() => false); }
  ok('room: joined after the reload', inside, p.url());
  const loose = () => p.evaluate(() => !!window.__push || !!window.__vignette || !!window.__slLooseAds);
  ok('room: no outside ad code', !(await loose()));
  await age(p, 60); await go(p, `${ROOM}/`); await p.evaluate(() => scrollTo(0, 900)); await wait(700);
  ok('room, shelf: no outside ad code', !(await loose()));
}
await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
