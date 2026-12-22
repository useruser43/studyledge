// Capture a card picture for titles with no Flashpoint screenshot: runs the
// title in headless Firefox and saves a frame to the scratch folder.
// Usage: npx astro preview --port 4329 &   node scripts/capture-shot.mjs <outdir> <slug> [slug...]
// then:  python3 scripts/make-shot.py <slug> <outdir>/<slug>.png
import puppeteer from 'puppeteer-core';

const [out, ...slugs] = process.argv.slice(2);
const browser = await puppeteer.launch({ extraPrefsFirefox: { 'media.volume_scale': '0.0' }, browser: 'firefox', executablePath: '/usr/bin/firefox', headless: true, args: ['--no-remote'] });
const page = await browser.newPage();
await page.setViewport({ width: 800, height: 500 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const slug of slugs) {
  await page.goto(`http://localhost:4329/flash/index.html?swf=${slug}.swf`, { waitUntil: 'load' });
  await wait(12000);
  await page.mouse.click(400, 250);   // dismiss "click to start" overlays
  await wait(6000);
  await page.screenshot({ path: `${out}/${slug}.png` });
  console.log('captured', slug);
}
await browser.close();
