# Browser tests

Real-browser checks (Firefox, headless) of a production build, served the way
GitHub Pages serves it (under /studyledge/).

Every test browser starts muted (`media.volume_scale` `0.0`); keep that in any new script.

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

```bash
node scripts/tests/shared.mjs   # shared counts are reused between visitors (fresh local Worker, without --var SHARED:off)
```

- `node scripts/inbox.mjs [file.md]`: pulls open title requests and problem reports from the live site (admin key from ~/.config/studyledge/admin-key) into a Markdown list.

# Title page additions (2026-12-14): More like this, likes, friend rooms

```bash
node scripts/tests/chat-filter.mjs                      # friend room word rules (no server needed)
# local Worker, fresh state: rm -rf .wrangler/state && npm run dev:api  (with ADMIN_KEY_SHA256 of "testkey" and SHARED:off, see api.mjs)
node scripts/tests/api.mjs                              # run first: expects an empty database
node scripts/tests/rooms.mjs                            # /api/v likes, /api/c rooms, WebSocket rules, reports, owner close
node scripts/tests/friends-ui.mjs http://localhost:8787 # browser: row, likes, two people in a room, second tab takes over, panel over ads, fullscreen zoom (all outside requests blocked)
node scripts/tests/guards.mjs http://localhost:8787      # ad frame only runs inside StudyLedge, http moves to https, "/" can be typed
node scripts/tests/social-room.mjs http://localhost:8787 # Social Bar never loads on a page with a friend room open (stand-in ad script)
node scripts/tests/big-tiles.mjs http://localhost:8787  # shelf big tiles (fresh database; seeds its own opens)
node scripts/tests/drillion.mjs                         # Drillion: autocorrect, "Did you mean", answer lists, 30 days without repeats (no server needed)
node scripts/tests/drillion-ui.mjs http://localhost:8787 # Drillion in its title page: whole daily, reload, Infinite, phone size, time running out
node scripts/tests/fullscreen-scan.mjs [slug ...]       # every HTML5 title in ~/Documents/studyledge-files: helper present, follows fullscreen (ok) or gets zoomed (scale)
node scripts/tests/flash-fullscreen.mjs <outdir> <slug> # Flash titles: pictures at normal size and in real Fullscreen (needs astro preview, see its top). Small in the middle? Add the slug to FORCE_SCALE in public/flash/viewer.js
```
