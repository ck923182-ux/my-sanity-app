# API Monitor Agent — Complete Testing Guide

**Live URL:** `https://my-sanity-app.vercel.app`  
**Agent Dashboard:** `https://my-sanity-app.vercel.app/agent`

---

## Before You Start — One-Time Setup

### 1. Run the database migration (once only)
```
https://my-sanity-app.vercel.app/api/demo/migrate
```
Expected response:
```json
{ "success": true, "message": "Migration complete." }
```

### 2. Log in as admin
```
https://my-sanity-app.vercel.app/login
```
Use your admin email and password. This gives you access to the agent dashboard.

### 3. Reset all data (clean slate)
```
https://my-sanity-app.vercel.app/agent/logs
```
Click the **Reset All Data** button (top right, red). Confirm. Dashboard goes to zero.

---

## Part 1 — Basic Traffic (Healthy Requests)

Hit these URLs in the browser. Each returns JSON instantly.

### Products API — normal
```
https://my-sanity-app.vercel.app/api/demo/products
```
Response: list of 5 products (iPhone, MacBook, AirPods, iPad, Watch)

### Get one product
```
https://my-sanity-app.vercel.app/api/demo/products?id=1
https://my-sanity-app.vercel.app/api/demo/products?id=3
```
Response: single product details

### Posts API — normal
```
https://my-sanity-app.vercel.app/api/demo/posts
```
Response: list of blog posts with cacheHit: true (~12ms)

### Search API — normal
```
https://my-sanity-app.vercel.app/api/demo/search?q=nextjs
```
Response: search results

### Users API — normal
```
https://my-sanity-app.vercel.app/api/demo/users
```
Response: user profile data (~75ms)

### Newsletter — normal
```
https://my-sanity-app.vercel.app/api/demo/newsletter
```
Response: subscribed successfully (~235ms)

### Analytics — normal
```
https://my-sanity-app.vercel.app/api/demo/analytics
```
Response: event recorded (~95ms)

### Monitor — normal
```
https://my-sanity-app.vercel.app/api/demo/monitor?scenario=success
```
Response: demo request completed successfully

✅ **After hitting 5–6 of these**, go to the dashboard:
```
https://my-sanity-app.vercel.app/agent
```
You should see: Total API Calls rising, all endpoints showing 🟢 Healthy.

---

## Part 2 — Slow Requests (Latency Warning)

These simulate APIs with database performance problems. Each takes 2–5 seconds.

### Slow posts (missing DB index — 2700ms)
```
https://my-sanity-app.vercel.app/api/demo/posts?scenario=slow
```
Hit **4 times**. Average duration crosses 2000ms threshold.

### Slow search (full table scan — 3800ms)
```
https://my-sanity-app.vercel.app/api/demo/search?scenario=slow
```
Hit **4 times**.

### Slow users (auth service timeout — 2900ms)
```
https://my-sanity-app.vercel.app/api/demo/users?scenario=slow
```
Hit **4 times**.

### Buy product (legitimate slow operation — 80ms)
```
https://my-sanity-app.vercel.app/api/demo/products?id=1&buy=true
```

✅ **After these**, go to:
```
https://my-sanity-app.vercel.app/agent/stats
```
Endpoints with slow requests show 🟡 Warning or 🔴 Critical health badge.
The **Avg Time** column shows a coloured bar — longer bar = slower API.
The **Uptime %** column shows how healthy each endpoint is.

---

## Part 3 — Failure Requests (Error Rate)

These return HTTP 500 — controlled failures.

### Posts — service unavailable
```
https://my-sanity-app.vercel.app/api/demo/posts?scenario=failure
```
Response: `503 Service Unavailable` — DB connection pool exhausted

### Search — index rebuilding
```
https://my-sanity-app.vercel.app/api/demo/search?scenario=failure
```
Response: `503` — search index rebuilding

### Users — auth service down
```
https://my-sanity-app.vercel.app/api/demo/users?scenario=failure
```
Response: `502` — JWT signing key rotation

### Newsletter — ESP failure
```
https://my-sanity-app.vercel.app/api/demo/newsletter?scenario=failure
```
Response: `502` — email provider returned 500

### Analytics — DB write failure
```
https://my-sanity-app.vercel.app/api/demo/analytics?scenario=failure
```
Response: `500` — write replica behind

### Monitor — controlled 500
```
https://my-sanity-app.vercel.app/api/demo/monitor?scenario=failure
```
Response: `500` — simulated server error

Hit **each 5 times**. Then check:
```
https://my-sanity-app.vercel.app/agent/stats
```
Endpoints show 🔴 Critical. Error Rate column shows 50%+.

---

## Part 4 — Server Crashes (Real Exceptions Thrown)

These are the most important scenarios — the handler throws an unhandled exception.
The agent captures **errorType** and **errorMessage** automatically.

### Crash 1 — Null dereference (buy product that doesn't exist)
```
https://my-sanity-app.vercel.app/api/demo/products?id=999&buy=true
```
What happens internally:
```
DB returns null for id=999
Code does: null!.stock  ← TypeError thrown
Agent captures: errorType=TypeError, errorMessage="Cannot read properties of null"
```
Hit **5 times** (wait 3 seconds between hits).

### Crash 2 — Memory overload (no LIMIT on query)
```
https://my-sanity-app.vercel.app/api/demo/products?overstock=true
```
What happens internally:
```
Loads 500,000 records into memory
Throws: RangeError("Out of memory: attempted to process 500,000 records without pagination")
Agent captures: errorType=RangeError, errorMessage="Out of memory..."
```
Hit **5 times**.

### Crash 3 — Heap exhaustion
```
https://my-sanity-app.vercel.app/api/demo/crash?scenario=memory
```
What happens internally:
```
Loads 100,000 records × 1KB each into array
Throws: RangeError("Heap limit exceeded while serializing 100,000 records")
```
Hit **5 times**.

### Crash 4 — Database query error
```
https://my-sanity-app.vercel.app/api/demo/blog-posts?scenario=crash
```
What happens internally:
```
Runs SQL: SELECT nonexistent_column_xyz FROM api_request_logs
PostgreSQL throws: column "nonexistent_column_xyz" does not exist
Real database error — not simulated
```
Hit **5 times**.

### Crash 5 — Upstream service malformed response
```
https://my-sanity-app.vercel.app/api/demo/payments?scenario=failure
```
Response: `429` — rate limit exceeded (leaked API key abuse)

✅ **After crashes**, check Request Logs:
```
https://my-sanity-app.vercel.app/agent/logs
```
- Rows highlighted in **red**
- **Server Error** column shows error type badge (TypeError, RangeError)
- Full error message visible on hover/expand
- Red crash banner at top of page listing all crashes

---

## Part 5 — Security Vulnerability Detection

### Payments API — hardcoded credentials
```
https://my-sanity-app.vercel.app/api/demo/payments?scenario=normal
```
Hit **5 times** then investigate manually (Part 6).

The source code contains hardcoded API keys:
```ts
const STRIPE_SECRET_KEY = "stripe_secret_DEMO_hardcoded..."
const PAYMENT_WEBHOOK_SECRET = "webhook_secret_DEMO_hardcoded..."
```
The agent scans the source file and detects these automatically.

---

## Part 6 — Manual AI Investigation

### From the dashboard
1. Go to: `https://my-sanity-app.vercel.app/agent`
2. Scroll to **AI Investigation** section
3. Type the path you want to investigate, e.g.:
   ```
   /api/demo/products
   ```
4. Click **Investigate API**
5. Watch the results appear:

| Phase | What appears | Time |
|---|---|---|
| Instant | Source file path | 0s |
| 1s | Runtime: duration + HTTP status | 1s |
| 1s | Bottleneck: slowest operation name + % | 1s |
| 2s | Root Cause: explanation | 2s |
| 2s | Developer Recommendation: priority + fix | 2s |
| 2s | Source Code: relevant lines | 2s |
| 10–60s | AI Diagnosis: 5-section Manus analysis | wait |

### Recommended paths to investigate
```
/api/demo/products          → shows null dereference crash
/api/demo/crash             → shows memory/heap crash
/api/demo/payments          → shows security: hardcoded credentials
/api/demo/posts             → shows slow DB query bottleneck
/api/demo/search            → shows missing search index
/api/demo/blog-posts        → shows real PostgreSQL error
```

---

## Part 7 — Automatic Investigation (No Action Needed)

After hitting any crash endpoint 3+ times, the agent investigates automatically.

Check:
```
https://my-sanity-app.vercel.app/agent/investigations
```

Each investigation shows:
- API path + status badge (processing / completed / failed)
- Source file location
- Bottleneck operation + duration + % of request
- Root cause explanation
- Developer recommendation with priority
- Source code context
- AI Diagnosis from Manus AI

Click **View details** on any investigation for the full report.

---

## Part 8 — All Dashboard Pages

| Page | URL | What it shows |
|---|---|---|
| Overview | `/agent` | Total calls, errors, health table, issues |
| API Health | `/agent/stats` | Uptime %, response time bars, severity summary |
| Request Logs | `/agent/logs` | Every request: IP, country, platform, browser, error |
| AI Diagnosis | `/agent/health-ai` | Auto-picks worst endpoint and diagnoses it |
| Issues | `/agent/issues` | Detected issues with lifecycle (open/investigating/resolved) |
| Investigations | `/agent/investigations` | Full investigation history |

---

## Complete Test Sequence (20 minutes)

```
Step 1  → Run migration:    /api/demo/migrate
Step 2  → Reset data:       /agent/logs → Reset All Data
Step 3  → Healthy traffic:  /api/demo/products          × 5
Step 4  → Healthy traffic:  /api/demo/monitor?scenario=success × 5
Step 5  → Slow traffic:     /api/demo/posts?scenario=slow      × 4
Step 6  → Slow traffic:     /api/demo/search?scenario=slow     × 4
Step 7  → Failures:         /api/demo/posts?scenario=failure   × 5
Step 8  → Failures:         /api/demo/search?scenario=failure  × 5
Step 9  → View dashboard:   /agent → see health change to warning/critical
Step 10 → Crash:            /api/demo/products?id=999&buy=true × 5
Step 11 → Crash:            /api/demo/crash?scenario=memory    × 5
Step 12 → View crash logs:  /agent/logs → red rows + error details
Step 13 → View issues:      /agent/issues → auto-detected issues
Step 14 → View investigations: /agent/investigations → auto-triggered
Step 15 → Manual AI:        /agent → AI Investigation → /api/demo/payments
Step 16 → AI result:        Wait 30–60s → see AI Diagnosis appear
Step 17 → View full report: /agent/investigations → View details
```

---

## All Public Demo URLs (No Login Required)

```
GET /api/demo/products
GET /api/demo/products?id=1
GET /api/demo/products?id=999
GET /api/demo/products?id=1&buy=true
GET /api/demo/products?id=999&buy=true      ← crash: TypeError
GET /api/demo/products?overstock=true        ← crash: RangeError

GET /api/demo/posts
GET /api/demo/posts?scenario=slow
GET /api/demo/posts?scenario=failure
GET /api/demo/posts?scenario=cache-miss

GET /api/demo/search?q=nextjs
GET /api/demo/search?scenario=slow
GET /api/demo/search?scenario=failure

GET /api/demo/users
GET /api/demo/users?scenario=slow
GET /api/demo/users?scenario=failure

GET /api/demo/newsletter
GET /api/demo/newsletter?scenario=slow
GET /api/demo/newsletter?scenario=failure

GET /api/demo/analytics
GET /api/demo/analytics?scenario=slow
GET /api/demo/analytics?scenario=failure

GET /api/demo/payments?scenario=normal
GET /api/demo/payments?scenario=slow
GET /api/demo/payments?scenario=failure

GET /api/demo/monitor?scenario=success
GET /api/demo/monitor?scenario=slow
GET /api/demo/monitor?scenario=failure

GET /api/demo/crash?scenario=memory         ← crash: RangeError
GET /api/demo/crash?scenario=timeout        ← crash: Error
GET /api/demo/crash?scenario=type           ← crash: TypeError

GET /api/demo/blog-posts?scenario=normal
GET /api/demo/blog-posts?scenario=slow
GET /api/demo/blog-posts?scenario=crash     ← real DB error
GET /api/demo/blog-posts?scenario=null-crash
```

---

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Dashboard empty after hitting APIs | Not logged in to dashboard | Login at `/login` first |
| Investigation not appearing | Need 3+ errors, wait 60s | Hit crash URL 5× with 3s gaps |
| `column ip does not exist` error | Migration not run | Hit `/api/demo/migrate` once |
| All endpoints return 500 | Neon DB password expired | Update `DATABASE_URL` in Vercel env vars |
| AI Diagnosis stuck on "processing" | Manus AI is slow | Wait up to 60 seconds |
| Rate limit 429 on demo endpoints | Too many requests | Wait 60s or reset at `/agent/logs` |
