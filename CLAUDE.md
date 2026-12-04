# Phòng khám 5S CRM

Cloudflare Worker + D1 + static assets. The owner talks to Claude in Vietnamese; reply in Vietnamese. Clinic: Phòng khám 5S (urology, andrology, female urology). Website lives in the separate repo `phongkham5s-website` (static, built by `_nguon/build.py`; `crm_url` and `google_calendar_url` in `_nguon/thong-tin.json` point at this app).

## Deploys
Cloudflare Workers Builds deploys every push to `main` to production. Work on a branch, open a PR, and get the owner's go-ahead before merging. Never commit secrets; they live in Cloudflare (Settings > Variables and Secrets): ADMIN_PASSWORD, STAFF_PASSWORD, DOCTOR_PASSWORD, SESSION_SECRET, FB_*, ZALO_*.

## Architecture
- `src/store.js`: one table `docs(coll,id,data JSON,updated,deleted,ref,ts)`. Writes merge (chat `messages` are unioned, `config/log` and `config/access` items unioned) so concurrent writers do not lose messages. `coll='secret'` is never synced to the browser.
- `src/engine.js`: all business logic on an in-memory `S` (chats, appts, camps, wait, scripts, settings, log). Mutate only through `saveDoc`/`saveChat`/`pushMsgs`/`logAuto`; `persist()` writes the dirty docs, and `outbox` holds nv messages for fb/zalo. Times are Vietnam time (UTC+7) via helpers; never use local Date getters on the server.
- `src/worker.js`: routes `/api/*` (admin, bearer token from `/api/login`), `/w/*` (public widget, per-chat token), `/api/site` (same contract as the old Google Apps Script `dat-lich.gs`), `/webhook/fb|zalo`, cron `*/2 * * * *` (scope "recent") and `0 2 * * *` (daily, 9:00 VN, scope "all").
- `public/index.html`: the admin page (originally a claude.ai artifact). A shim at the top of `<head>` provides `window.claude.use("db")` backed by `/api/sync` polling (3 s) and PUT `/api/doc/...` with partial patches. Client-side automation is disabled when `window.SERVER_MODE`; the server cron does it. Business rules exist in both `engine.js` and the page (the page keeps some for previews and the script tester); change both.
- `public/widget.js`: embeddable chat, no dependencies, styles prefixed `pk5-`.

## Testing
`npm install`, `.dev.vars` with `ADMIN_PASSWORD=test123` and `ALLOW_TEST_TIME=1`, `npx wrangler dev --port 8787 --test-scheduled`, then `node test/e2e.mjs` (Playwright; uses `/api/run-auto` with header `x-test-now` to fast-forward automation).
