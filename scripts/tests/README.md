# Browser tests

Real-browser checks (Firefox, headless) of a production build, served the way
GitHub Pages serves it (under /studyledge/).

```bash
# one-time: the test driver (not a site dependency)
npm i --no-save puppeteer-core

# build + serve
SITE_URL=https://useruser43.github.io BASE_PATH=/studyledge npx astro build --outDir /tmp/ghp/studyledge
(cd /tmp/ghp && python3 -m http.server 8088 &)

node scripts/tests/site.mjs /tmp/ghp      # every page: errors, failed requests, search/filters/theme, viewer input checks, no sideways scroll
node scripts/tests/titles.mjs /tmp/ghp    # every title loads in Ruffle; lists outside addresses the viewer lockdown blocked
```

"Serious error loading Ruffle: AbortError" right after a navigation is the test
leaving a page mid-load, not a bug.

# Rising pick / Daily pick rules

```bash
node scripts/tests/pick.mjs   # worker/pick.ts: rise by extra people, 3-person minimum, 7-day break, rotation fallback, New York days
```

- `node scripts/inbox.mjs [file.md]`: pulls open title requests and problem reports from the live site (admin key from ~/.config/studyledge/admin-key) into a Markdown list.
