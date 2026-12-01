# API Monitor & AI Investigation Agent — Client Demo Guide

> **Demo date:** Tomorrow
> **Duration:** ~20–30 minutes
> **What this product is:** A self-monitoring AI agent that watches every API route, detects failures and slowdowns, reads its own source code, and uses Manus AI to produce a structured root-cause diagnosis — all automatically.

---

## Part A — Night Before / Morning Of (Preparation, ~15 min)

### A1. Fix the database connection (CRITICAL — this is the known issue)

The production build currently fails at runtime with:

```
error: password authentication failed for user 'neondb_owner'
```

**Fix:**
1. Go to https://console.neon.tech → your project (`ep-small-cherry-bdpnixiw`)
2. Open **Connection Details** → copy the fresh connection string (with password)
3. Open `blog-frontend/.env.local` and replace the `DATABASE_URL` value:
   ```
   DATABASE_URL="postgresql://neondb_owner:<NEW_PASSWORD>@ep-small-cherry-bdpnixiw-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
   ```
4. Verify all other keys in `.env.local` are filled (checklist below).

### A2. Environment checklist (`.env.local`)

| Key | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Neon Postgres (fixed in A1) |
| `BETTER_AUTH_SECRET` | ✅ | ≥32 chars — already set |
| `BETTER_AUTH_URL` | ✅ | `http://localhost:3000` for local demo |
| `NEXT_PUBLIC_BETTER_AUTH_URL` | ✅ | same |
| `MANUS_API_KEY` | ✅ | Needed for AI investigation |
| `MANUS_PROJECT_ID` | ✅ | ties tasks to your Manus project |
| `SANITY_WRITE_TOKEN` | ✅ | already set |
| `SANITY_WEBHOOK_SECRET` | ✅ | already set |
| `ADMIN_API_SECRET` | ✅ | already set |
| `NEXT_PUBLIC_SANITY_*` | ✅ | already set |
| `ADMIN_EMAIL` / `ADMIN_NAME` | ✅ | your admin account |

### A3. Verify the DB schema exists

In Neon console → **SQL Editor**, run:

```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public';
```

You must see these 6 tables (if missing, run the file `agent-monitoring.postgres.sql` in the SQL editor):
- `api_request_logs`
- `api_request_reservations`
- `agent_investigations`
- `agent_issues`
- `agent_rate_limits`
- `agent_history_migrations`

### A4. Wipe all existing data (fresh slate)

Run in the Neon SQL Editor:

```sql
TRUNCATE TABLE api_request_logs;
TRUNCATE TABLE api_request_reservations;
TRUNCATE TABLE agent_investigations;
TRUNCATE TABLE agent_issues;
TRUNCATE TABLE agent_rate_limits;
```

> Keep this SQL saved — you may want to reset mid-demo too (Section D).

### A5. Verify the build works

```powershell
cd e:\chandan-workplace\my-sanity-app\blog-frontend
npm run build
```

Must finish with the route table listing `/agent`, `/api/agent/*`, etc. — no errors.

**If build says "Another next build process is already running":** delete the `.next` folder and rebuild.

### A6. Verify login works

Run the demo in **dev mode** (the demo endpoint is disabled in production mode):

```powershell
npm run dev
```

1. Open http://localhost:3000/login
2. Log in with your admin email and password
3. Confirm you land on the homepage without errors
4. Open http://localhost:3000/agent — the dashboard must load (all counters zero)

> **Important:** use `npm run dev` for the demo. `/api/demo/monitor` returns 404 when `NODE_ENV=production` (i.e. after `npm run build && npm run start`), because the endpoint is dev-only by design. If you insist on a production build for the demo, generate traffic using the real blog APIs instead (see C1 note).

---

## Part B — Demo Setup (10 minutes before the client joins)

1. `npm run dev` (or `npm run build && npm run start` — see note above)
2. Browser: open 2 tabs — http://localhost:3000 and http://localhost:3000/agent
3. Log in as admin
4. Confirm dashboard shows **0 total calls, 0 issues** (fresh slate)
5. Open a 3rd tab ready at `http://localhost:3000/api/demo/monitor?scenario=failure`
6. Have the Neon SQL editor open in another window (for the reset SQL if needed)

---

## Part C — Live Demo Script (what you show, in order)

### C0. Opening line (30 sec)

> "This is a Next.js blog. Behind it there's an AI agent that monitors every API call in real time, detects failures and slowdowns automatically, then reads its own source code and asks an AI (Manus) to diagnose the root cause. Let me show you the whole loop live."

### C1. Generate healthy traffic (1 min)

In the browser (logged in), visit each of these a few times:

```
http://localhost:3000/api/demo/monitor?scenario=success   ← 5 times
http://localhost:3000/api/demo/monitor?scenario=slow      ← 3 times (each takes ~2.5s)
```

Then also click around the public blog: `/`, `/blog`, `/about` — every page view also hits monitored APIs.

**Note:** demo rate limit is 20 requests/minute. If you hit 429, wait 60s.

### C2. Show the Dashboard (2 min) — http://localhost:3000/agent

Point out:
- **Total API Calls / Successful Calls / Errors / Average Response** — live counters
- Auto-refresh every 5 seconds ("watch the numbers update by themselves")
- **API Health table** — each monitored route with health badge 🟢/🟡/🔴
- The slow demo calls (~2500 ms) will already show **amber "slow-api" warning**

### C3. Show Request Logs (2 min) — http://localhost:3000/agent/logs

Point out:
- Every request captured: method, path, status, duration
- Duplicate detection: same request twice within 5 seconds gets flagged `isDuplicate` (fingerprinted with HMAC — no double processing)
- Timing per operation inside each request

### C4. Show API Health stats (2 min) — http://localhost:3000/agent/stats

Point out the full table:
- Health badge per endpoint
- Server errors (5xx) counted separately from client errors (4xx)
- **Key point:** the agent only escalates on *server* errors — a 401/404 doesn't cause false alarms
- The slow endpoint now shows: avg time ~2500 ms → **warning/critical**

### C5. Trigger the failure scenario (2 min)

```
http://localhost:3000/api/demo/monitor?scenario=failure   ← 4-5 times
```

Each returns a controlled HTTP 500.

Now go back to **/agent/stats** — the demo route flips to 🔴 **critical** with a high server-error rate.

> **Say:** "The agent noticed this instantly. Now watch what happens on its own — it will decide whether this deserves an investigation."

### C6. The AUTOMATIC investigation (the money shot, 5 min)

Wait on the dashboard. The auto-investigator fires when, over the last 10 requests for the route:
- ≥2 server errors AND ≥50% server-error rate, OR
- average duration ≥2000 ms

Watch **/agent** — an **Issue** appears by itself with status `investigating`.

> **Say:** "Nobody clicked anything. The agent saw the errors, checked its policy — enough errors, no active investigation, no recent one in the last 10 minutes — and launched an investigation on its own."

**What it did behind the scenes (explain while the AI processes):**
1. Resolved `/api/demo/monitor` → found `app/api/demo/monitor/route.ts` on disk
2. Read the source, extracted named operations and their timings
3. Found the bottleneck (the 2.5 s `demo-simulated-delay`) and mapped it to exact source lines
4. Extracted the surrounding code as evidence
5. Sent all of it to Manus AI as a structured prompt
6. Created the investigation record and linked an issue

### C7. Show the AI Diagnosis (3 min)

**http://localhost:3000/agent** (dashboard, AI Investigation section) or **http://localhost:3000/agent/issues** → click **View investigation**.

The investigation detail page shows, in order:
- **Bottleneck Analysis** — operation name, duration, % of request impact
- **Runtime Operations** — every timed operation
- **Root Cause** — likely cause + explanation + the exact source lines
- **Developer Recommendation** — priority badge (high/medium/low), title, concrete fix, reason
- **Source Context** — the actual code lines, syntax-highlighted
- **AI Diagnosis (Manus)** — 5 structured sections: Root Cause / Evidence / Source / Recommendation / Assumptions

> **Say:** "This is not a chatbot transcript. The AI returns a strict JSON schema — root cause, evidence, source, recommendation, assumptions — so every investigation renders identically and is machine-readable."

### C8. Show Issue lifecycle (2 min) — http://localhost:3000/agent/issues

Point out:
- Filters: All / Open / Investigating / Resolved / Recurring
- The issue's full lifecycle: `open` → `investigating` → `resolved`
- Occurrence counter — if the same problem returns, it reopens and increments
- You can manually change an issue status via the dropdown (also demonstrate this)

### C9. Show auto-recovery (2 min)

Now hit the success scenario several times:

```
http://localhost:3000/api/demo/monitor?scenario=success   ← 5-6 times
```

After the investigation completes and the endpoint is healthy again, the agent verifies recovery and flips the issue to **resolved** automatically.

> **Say:** "The loop is closed: detect → investigate → diagnose → verify recovery → resolve. All without a human."

### C10. Wrap-up (1 min)

Summary points:
- Zero-config monitoring — any route wrapped in `withApiMonitoring` is covered
- Issues are deduplicated by fingerprint, tracked with recurrence
- AI diagnosis is structured, consistent, and developer-actionable
- Rate limiting, duplicate detection, and recovery are built into every monitored route
- All data lives in Postgres (Neon) — full history in investigations and issues

---

## Part D — Mid-Demo Reset (if things get messy)

In the Neon SQL editor, run the 5 TRUNCATE statements from A4, then refresh `/agent`. Everything goes back to zero instantly.

If you hit a rate limit (429) and don't want to wait 60 seconds:
```sql
TRUNCATE TABLE agent_rate_limits;
```

---

## Part E — Troubleshooting Cheat Sheet

| Symptom | Cause | Fix |
|---|---|---|
| `/agent` = 500 | DB auth failed | Refresh `DATABASE_URL` (A1), restart |
| Redirect to `/login` | No session | Log in first at `/login` |
| `/api/demo/monitor` = 404 | Running production build | Use `npm run dev` |
| 429 rate limit | >20 demo calls/min | Wait 60s or truncate `agent_rate_limits` |
| AI diagnosis stuck on "processing" | `MANUS_API_KEY` invalid or Manus slow | Verify key; diagnosis can take 30–60s
| Investigation fails after 10 min | Manus timeout | Retry investigation; check Manus status |
| No auto-investigation triggers | <3 requests or cooldown active | Generate more traffic; wait 10 min or truncate `agent_investigations` |
| Build lock error | Stale `.next` lock | Delete `.next` folder, rebuild |

---

## Part F — Timing Plan (total ~25 min)

| Step | Section | Time |
|---|---|---|
| Intro + healthy traffic | C0–C1 | 2 min |
| Dashboard + Logs + Stats | C2–C4 | 6 min |
| Trigger failure | C5 | 2 min |
| Automatic investigation | C6 | 5 min |
| AI diagnosis | C7 | 3 min |
| Issue lifecycle + recovery | C8–C9 | 4 min |
| Wrap-up | C10 | 1 min |
| **Buffer** | | 2 min |

---

## Part G — Key Numbers to Memorize (in case the client asks)

- Duplicate detection window: **5 seconds** (HMAC-SHA256 fingerprint)
- Minimum requests before auto-investigation: **3**
- Server-error trigger: **≥2 errors AND ≥50% rate**
- Slow API trigger: **≥2,000 ms average** (warning at ≥1,000 ms)
- Investigation cooldown: **10 minutes** per API
- Max investigation duration: **10 minutes** (then auto-fail)
- Log capacity: **5,000 requests**, investigations: **100**, issues: **500**
- Rate limits: demo 20/min, investigate 5/min, polling 30/min
- Health check window for auto triggers: **last 10 non-duplicate requests**
