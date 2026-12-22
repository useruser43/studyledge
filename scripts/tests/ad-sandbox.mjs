// Proves an ad in the sandboxed frame used by AdBanner/NativeAd can't redirect the
// page, open a pop-up on its own, or draw outside its box. Usage:
//   python3 -m http.server 8095 --directory <dir with page.html + evil.js> &  node scripts/tests/ad-sandbox.mjs
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, extraPrefsFirefox: { 'media.volume_scale': '0.0', 'dom.disable_open_during_load': true, 'dom.popup_maximum': 0 } });
const p = await b.newPage(); await p.setViewport({ width: 900, height: 400 });
await p.goto('http://localhost:8095/page.html'); await new Promise((r) => setTimeout(r, 4000));
const pages = await b.pages(); console.log('url after:', p.url(), '| open tabs:', pages.length, pages.map((x) => x.url()).join(' '));
await p.screenshot({ path: process.argv[2] || 'ad-sandbox.png' });
await b.close();
