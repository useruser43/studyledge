# Break Room stats, reports and weekly briefing: design

Date: 2026-12-10. Status: approved, built and live on 2026-12-10 (except the weekly task, which needs GitHub connected to the owner's Claude account).

## Intent

The owner wants to know which Break Room titles people actually use, and to
hear about broken titles without checking by hand. Instead of a text message,
a scheduled Claude task runs once a week. It fixes what it can, hides what it
can't, and sends the owner a briefing they read in the Claude mobile app.

## Goals

1. **Open counts:** count each title's opens, show the count on its page, and add a "Top" view to the shelf.
2. **Report broken:** a button on each title page, with an optional short note.
3. **Weekly task:**
   - reads the stats
   - tries to fix titles that several different people reported
   - hides the ones it can't fix
   - pushes the result live after the safety checks pass
   - always sends the owner a briefing

## Non-goals

- No text messages, email or push services. The briefing is the only notification.
- No accounts, logins, ratings, comments or leaderboards.
- No change to the public pages beyond one line in the privacy policy.

## Anti-goals (a failure even if it works)

- **Revealing the Break Room.** Nothing on a public page (home, about, privacy, terms, contact, 404, sitemap, robots) may name it, link to it, or call its endpoints. The API's names must not say "break", "room", "game" or "play".
- **Banned words.** The site must never show "game", "play", "player" or "gaming". Counts are called **opens**.
- **The weekly task breaking the live site, or deploying a change that fails the checks.**
- **Spam deciding what's broken.** One person spamming the button must not make a title count as broken.
- **Storing personal data.** No raw IP addresses and no cookies; only a hash that changes every day (see Privacy).

## Constraints

- The site is Astro 7, built to static `dist/`, served by Cloudflare Workers static assets (`wrangler.jsonc`, Worker name `studyledge`). Every push to `main` deploys through Workers Builds.
- The repo `useruser43/studyledge` is public. Secrets never go in the repo.
- The Break Room lives at `/<room>/`, with `room` in `src/data/room.ts`. Title pages are `/<room>/<slug>/` (`src/pages/[room]/[slug].astro`) and the shelf is `src/pages/[room]/index.astro`.
- Titles come from `src/data/flash-games.ts` (Flash) and `src/data/html-titles.ts` (HTML5), merged in `src/data/games.ts`.
- Cloudflare free plan: D1 (5 GB, 5M reads and 100k writes a day) and Workers (100k requests a day) are far above current traffic.
- Ads only run on `studyledge.com`. Stats should also only be recorded there, so local tests and previews don't pollute them.

## Approaches considered

1. **Worker + D1 database. The weekly task fixes titles and pushes them live once the safety checks pass, and hides the ones it can't fix.** **Chosen by the owner.** Broken titles get dealt with without waiting on anyone. The checks protect site uptime and the hidden room. The trade-off is that a fix goes live unreviewed, so the briefing lists every change and each one can be undone.
2. **Same database, but fixes go into a pull request the owner approves from their phone.** Safer, but broken titles stay up until the owner taps approve.
3. **GitHub issues for reports, with no database.** Dropped: it still needs a server holding a GitHub key, and it can't count opens.

## Design

### 1. Server: a Worker in front of the static site

- Add `src/worker.ts` (`main` in `wrangler.jsonc`) with a D1 binding named `DB`.
- Set `assets.run_worker_first: ["/api/*"]`, so only API calls reach the Worker code and every other request stays a plain static file.
- Endpoints:

| Method + path | Who calls it | What it does |
|---|---|---|
| `POST /api/o` with body `{ s: slug }` | Title page, on load | Records an open. At most one counted open per visitor per title per hour. |
| `POST /api/r` with body `{ s: slug, n?: note }` | "Report broken" button | Records a report. At most one per visitor per title per day. Note is up to 200 characters, plain text. |
| `GET /api/t` | Shelf page | Returns the top 12 titles by opens in the last 7 days, plus all-time totals for every slug: `{ week: [[slug, n]...], total: { slug: n } }`. Cached 10 minutes. |
| `GET /api/x` with header `Authorization: Bearer <STATS_KEY>` | Weekly task | Full stats: opens by title (7-day and all-time), totals compared with the previous 7 days, unresolved reports with notes and distinct-reporter counts, and titles with 0 opens in 30 days. |
| `POST /api/x/resolve` with header `Authorization: Bearer <STATS_KEY>` and body `{ s: slug, action: "fixed" \| "hidden" \| "dismissed" }` | Weekly task | Marks a title's open reports as resolved. |

- **Input rules:**
  - Reject (400) any slug not in the list of known titles. Generate `src/data/slugs.json` at build time, or import the games list into the Worker.
  - Reject bodies over 1 KB.
  - Accept only `Content-Type: application/json`.
  - Accept only requests whose `Origin` is `https://studyledge.com` or `https://www.studyledge.com`. Admin calls use the bearer key instead.
- **Visitor hash:** `SHA-256(daily salt + IP + User-Agent)`, where the daily salt is derived from `STATS_KEY` and the date. It can't be reversed, and it can't be linked across days.
- **Secret:** `STATS_KEY` is a Worker secret set in the Cloudflare dashboard. It is never in the repo.

### 2. Database (D1)

```
opens(slug TEXT, day TEXT, visitor TEXT, hour INTEGER)  -- dedupe on (slug, visitor, day, hour)
open_totals(slug TEXT PRIMARY KEY, n INTEGER)            -- running all-time count
reports(id INTEGER PK, slug TEXT, day TEXT, visitor TEXT, note TEXT,
        created TEXT, resolved TEXT NULL, resolution TEXT NULL)  -- one per (slug, visitor, day)
```

- Rows in `opens` older than 60 days are deleted by a Cron Trigger on the same Worker. `open_totals` keeps the long-run counts.
- The schema lives in `migrations/0001_init.sql`.

### 3. Site changes (Break Room pages only)

- **Title page:**
  - After load, send `POST /api/o` with `navigator.sendBeacon` or `fetch` with keepalive. Only on the enabled hosts, the same check the ads use.
  - Show "N opens" next to the category, filled in from `/api/t`. Hide it if the call fails.
  - Add a small "Report broken" text button in the info row. It opens an inline note field ("What went wrong? optional") and a Send button, then shows "Thanks, we'll take a look."
  - One report per title per day per browser, also remembered in `localStorage` to stop repeat clicks.
- **Shelf page:** add a **"Top"** chip before the categories. It shows this week's top 12 in order, from `/api/t`. If the API fails, the chip is hidden.
- **Hidden titles:** add `src/data/hidden.ts`, exporting `hidden: string[]` (slugs). Hidden titles get no card and no page. Their files stay in `public/`. `games.ts` filters them out.
- **Privacy page:** add one generic sentence: "Some pages record anonymous usage counts and problem reports. These contain no names, accounts or cookies, and visitors can't be identified from them." It must not mention titles, the room or reports in a way that reveals the Break Room.

### 4. The weekly task (a cloud scheduled Claude task)

- **Schedule:** weekly. The owner picks the day and time when it's set up; the default is Sunday 6 pm in the owner's time zone.
- **Setup:** created with the `/schedule` skill. It gets the repo and `STATS_KEY` (kept in the task's private settings, never in the repo).
- **Each run:**
  1. **Fetch stats** from `GET /api/x`.
  2. **Pick the reported titles:** ones with **3 or more distinct reporters in the last 14 days**, among unresolved reports.
  3. **Try to fix each one** in a clone of the repo, using the known fix types:
     - restore start-up code that was wrongly removed
     - strip an outside script that the CSP blocks
     - replace a file missing from the source archive, if it can be found
     - fix a wrong path
  4. **If it can't fix a title,** it adds the title to `hidden.ts`.
  5. **Run the safety checks** (all must pass before pushing):
     - `npm run build` succeeds
     - the leak check: no file in `dist/` outside the room folder contains the room hash, "Break Room" or `/break/`, and no public page calls `/api/`
     - the wording check: no new visible text, name, slug or description contains the banned words
     - no file is over 25 MiB
     - the browser tests in `scripts/tests/` run, if a browser is available
  6. **If everything passes:** commit and push to `main`, then call `/api/x/resolve` for each title it handled.
     **If anything fails:** push nothing and say so in the briefing.
  7. **Write the briefing**, which is always sent and stays short:
     - this week's top 10 and total opens, compared with last week
     - what it fixed, hid, or couldn't handle, with commit links and how to undo
     - titles with 1–2 reports, and their notes, to watch
     - titles with 0 opens in 30 days, which the owner might remove
- **The weekly task never:**
  - changes public pages, ads, `room.ts` or `_headers`
  - deletes title files
  - touches anything outside the Break Room data and `public/apps` or `public/flash`

### 5. Testing

- **Worker unit tests (vitest):**
  - slug check
  - dedupe windows
  - Origin and bearer checks
  - body limits
  - the 3-reporter threshold query
- **Browser test additions:**
  - the Report button flow, against a local `wrangler dev` with a local D1
  - the "Top" chip renders and hides when the API fails
  - the leak check confirms no public page references `/api/`

## Decided by the owner

- No text messages. A weekly briefing in the Claude mobile app instead.
- The weekly task tries to fix automatically and notifies regardless (Option 1: fixes go live once the checks pass).

## My calls (please check)

- The "legit" threshold is **3 distinct reporters in 14 days**. Lower means faster fixes but more false alarms.
- Opens are deduped to 1 per visitor per title per hour.
- A title that can't be fixed is **hidden, not deleted**.
- Endpoint names are short and neutral (`/api/o`, `/api/r`, `/api/t`, `/api/x`).
- Stats are only recorded on studyledge.com.
- The briefing runs Sunday evening.

## Left to the builder

- The exact SQL, response shapes beyond the table above, and CSS for the button, field and chip, all matching the existing minimal dark look.
- Whether `/api/t` totals are fetched once per shelf load or embedded per page.

## Owner setup steps (one-time)

1. Create the D1 database in the Cloudflare dashboard (or with `wrangler d1 create studyledge`) and put its id in `wrangler.jsonc`.
2. Add the `STATS_KEY` secret to the Worker in the dashboard.
3. Approve the weekly task when it is created, and allow it to push to the repo.

## Changes made while building (2026-12-10)
- **Admin key:** there's no `STATS_KEY` Cloudflare secret. `wrangler.jsonc` holds only `ADMIN_KEY_SHA256`, the hash of the key. The key lives in the weekly task and, on the owner's PC, in `~/.config/studyledge/admin-key`.
- **Visitor hash salt:** a random value stored in D1 (the `meta` table), not derived from a secret.
- **No migrations or deploy-command change:** wrangler provisions D1 automatically from `database_name` on deploy, and the Worker creates its tables on first use.
- **Slug check:** done against the built shelf page through the `ASSETS` binding (`worker/index.ts`), so hidden or removed titles are rejected automatically.
- **Tests:** `scripts/tests/api.mjs` (17 checks) and `scripts/tests/stats-ui.mjs` (with and without the API), run against `wrangler dev`, instead of vitest.
- **Report button:** appears only once the API has answered, so it never shows up dead on previews.
- **Weekly procedure:** `docs/weekly-briefing.md`. Safety gate: `scripts/check-release.mjs`.
