# API Monitor Agent — Demo Endpoint Reference

Base URL: `http://localhost:3000`
All endpoints require admin login first: **http://localhost:3000/login**

---

## STEP 1 — Generate Traffic (Monitored Demo Endpoints)

These are the endpoints that show up in Request Logs, API Health, and trigger investigations.

### 1A. Success Request
```
GET http://localhost:3000/api/demo/monitor?scenario=success
```
Response:
```json
{ "success": true, "scenario": "success", "message": "Demo API request completed successfully." }
```
Run this **5–6 times** → shows healthy green traffic in logs.

---

### 1B. Slow Request (triggers latency warning)
```
GET http://localhost:3000/api/demo/monitor?scenario=slow
```
Response (after ~2.5 seconds):
```json
{ "success": true, "scenario": "slow", "simulatedDelayMs": 2500 }
```
Run this **3–4 times** → avg duration crosses 2000 ms threshold → endpoint turns **warning/critical**.

---

### 1C. Failure Request (triggers error investigation)
```
GET http://localhost:3000/api/demo/monitor?scenario=failure
```
Response:
```json
{ "success": false, "scenario": "failure", "message": "Controlled demo failure: simulated server error." }
```
HTTP status: **500**
Run this **4–5 times** → server error rate crosses 50% → endpoint turns **critical** → auto-investigation fires.

---

### 1D. Test Request (simple ping)
```
GET http://localhost:3000/api/agent/test-request
```
Response:
```json
{ "success": true, "message": "Test request successful" }
```
Run a few times to add baseline traffic.

---

### 1E. Revalidate (webhook — shows POST monitoring)
```
POST http://localhost:3000/api/revalidate
Headers: x-sanity-webhook-secret: my-super-secret-12345
Body: { "_type": "post", "slug": { "current": "test-slug" } }
```
Response:
```json
{ "success": true, "message": "Revalidation successful" }
```

---

### 1F. Update Post (Sanity write — has operation timing)
```
POST http://localhost:3000/api/update-post
Headers: Content-Type: application/json
         Cookie: (must be logged in as admin)
Body: { "id": "some-post-id", "title": "Updated Title" }
```
Response (success):
```json
{ "success": true, "message": "Post updated successfully" }
```
Response (missing fields — 400):
```json
{ "success": false, "message": "Both id and title are required" }
```
> This endpoint uses `operations.measure("sanity.patch.commit", ...)` so it produces **operation timings** — perfect for investigation source mapping.

---

## STEP 2 — View Monitoring Results (Dashboard Pages)

| Page | URL | What it shows |
|---|---|---|
| Overview Dashboard | http://localhost:3000/agent | Total calls, errors, issues, API health table |
| Request Logs | http://localhost:3000/agent/logs | Paginated log of every non-agent API call |
| API Health | http://localhost:3000/agent/stats | Per-route health: healthy / warning / critical |
| Issues | http://localhost:3000/agent/issues | Auto-detected issues, lifecycle, recommendations |
| Investigations | http://localhost:3000/agent/investigations | Full investigation history |
| AI Diagnosis | http://localhost:3000/agent/health-ai | AI health scan of worst endpoint |

---

## STEP 3 — Manual AI Investigation

### 3A. Start investigation via dashboard UI
1. Go to http://localhost:3000/agent
2. Scroll to **AI Investigation** section
3. Type the path: `/api/demo/monitor`
4. Click **Investigate API**
5. Watch: source file → bottleneck → root cause → source code → AI diagnosis

---

### 3B. Start investigation via API
```
POST http://localhost:3000/api/agent/investigate
Headers: Content-Type: application/json
         Cookie: (admin session)
Body: { "path": "/api/demo/monitor" }
```
Success response:
```json
{
  "success": true,
  "investigationId": "uuid",
  "apiPath": "/api/demo/monitor",
  "sourceAnalysis": {
    "filePath": "app/api/demo/monitor/route.ts",
    "runtime": { "duration": 2501, "status": 200 },
    "bottleneck": { "name": "demo-simulated-delay", "duration": 2500, "percentage": 99 },
    "rootCause": { "likelyCause": "...", "explanation": "..." },
    "developerRecommendation": { "priority": "high", "title": "...", "recommendation": "..." },
    "sourceContext": { "startLine": 1, "endLine": 80, "code": "..." }
  },
  "ai": { "taskId": "manus-task-id", "status": "processing" }
}
```

---

### 3C. Poll for AI result
```
GET http://localhost:3000/api/agent/investigate/{taskId}
```
While processing:
```json
{ "success": true, "taskId": "...", "status": "processing", "ai": null }
```
When complete:
```json
{
  "success": true,
  "taskId": "...",
  "status": "completed",
  "ai": {
    "rootCause": "The simulated delay operation...",
    "evidence": "2500ms recorded in operation timing...",
    "source": "Line 95 of app/api/demo/monitor/route.ts...",
    "recommendation": "Remove or conditionally disable the artificial delay...",
    "assumptions": "This is a demonstration endpoint..."
  }
}
```
Poll every 2–3 seconds for up to 60 seconds.

---

## STEP 4 — View Investigation Detail

After investigation is created:
```
GET http://localhost:3000/agent/investigations/{investigationId}
```
Shows full detail page with:
- Source file path
- Bottleneck operation + duration + % impact
- Runtime operations breakdown
- Root cause analysis
- Developer recommendation
- Source code context (highlighted)
- AI Manus diagnosis (5 sections)

---

## STEP 5 — Read Agent Data via API

### Get all request logs (paginated)
```
GET http://localhost:3000/api/agent/logs?page=1&limit=10
```
Response:
```json
{
  "total": 42,
  "page": 1,
  "limit": 10,
  "totalPages": 5,
  "logs": [...]
}
```

### Get API health stats
```
GET http://localhost:3000/api/agent/stats
```
Response:
```json
{
  "totalRequests": 42,
  "stats": [
    {
      "path": "/api/demo/monitor",
      "method": "GET",
      "health": "critical",
      "totalCalls": 10,
      "successCalls": 5,
      "errorCalls": 5,
      "serverErrorCalls": 5,
      "clientErrorCalls": 0,
      "averageDuration": 1800,
      "maxDuration": 2501,
      "errorRate": 50.0,
      "duplicateCalls": 0,
      "issues": [
        { "type": "high-server-error-rate", "message": "API server error rate is 50.0%.", "severity": "high" }
      ]
    }
  ]
}
```

### Get issues
```
GET http://localhost:3000/api/agent/issues
```
Response:
```json
{
  "success": true,
  "summary": { "total": 1, "open": 0, "investigating": 1, "resolved": 0, "recurring": 0 },
  "issues": [
    {
      "id": "uuid",
      "apiPath": "/api/demo/monitor",
      "title": "...",
      "status": "investigating",
      "priority": "high",
      "occurrenceCount": 1,
      "bottleneck": { "name": "demo-simulated-delay", "duration": 2500, "percentage": 99 }
    }
  ]
}
```

### Get all investigations
```
GET http://localhost:3000/api/agent/investigations
```

### Get single investigation by ID
```
GET http://localhost:3000/api/agent/investigations/{id}
```

---

## STEP 6 — Reset Everything (Fresh Slate)

### Via UI
1. Go to http://localhost:3000/agent/logs
2. Click **Reset All Data** button (top right)
3. Confirm → all data wiped

### Via API
```
POST http://localhost:3000/api/agent/reset
```
Response:
```json
{
  "success": true,
  "message": "All agent data cleared. Ready for a fresh demo.",
  "cleared": [
    "api_request_logs",
    "api_request_reservations",
    "agent_investigations",
    "agent_issues",
    "agent_rate_limits",
    "ai_store (in-memory)"
  ]
}
```

---

## Full Demo Sequence (copy-paste order)

```
# 1. Reset (clean start)
POST /api/agent/reset

# 2. Generate healthy traffic (5x)
GET /api/demo/monitor?scenario=success   × 5

# 3. Generate slow traffic (4x) — triggers latency warning
GET /api/demo/monitor?scenario=slow      × 4

# 4. Generate failures (5x) — triggers critical + auto-investigation
GET /api/demo/monitor?scenario=failure   × 5

# 5. Check logs
GET /api/agent/logs?page=1&limit=10

# 6. Check health
GET /api/agent/stats

# 7. Check issues (auto-investigation may have fired)
GET /api/agent/issues

# 8. Manual investigation
POST /api/agent/investigate  body: {"path":"/api/demo/monitor"}

# 9. Poll AI result every 3s
GET /api/agent/investigate/{taskId}

# 10. View full investigation
GET /agent/investigations/{investigationId}
```

---

## Rate Limits (don't hit these during demo)

| Endpoint | Limit |
|---|---|
| `/api/demo/monitor` | 20 req/min |
| `/api/agent/investigate` (POST) | 5 req/min |
| `/api/agent/investigate/[taskId]` (poll) | 30 req/min |
| `/api/agent/stats` | 120 req/min |
| `/api/agent/logs` | 120 req/min |
| `/api/agent/health-ai` | 5 req/min |

Hit 429? Run: `POST /api/agent/reset` (clears rate limit table too).
