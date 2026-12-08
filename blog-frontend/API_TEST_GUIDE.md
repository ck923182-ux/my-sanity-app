# API Monitor Agent — Test Guide

**Live URL:** `https://my-sanity-app.vercel.app`  
**Dashboard:** `https://my-sanity-app.vercel.app/agent`

---

## One-Time Setup (do this first)

**1. Run migration**
```
https://my-sanity-app.vercel.app/api/demo/migrate
```
Expected: `{ "success": true, "message": "Migration complete." }`

**2. Login to dashboard**
```
https://my-sanity-app.vercel.app/login
```

**3. Reset all data**  
Go to `https://my-sanity-app.vercel.app/agent/logs` → click **Reset All Data** → confirm.

---

## Products API — All Scenarios

Base URL: `https://my-sanity-app.vercel.app/api/demo/products`

---

### ✅ Normal — List all products
```
/api/demo/products
```
- Returns all 5 products
- Status: `200`
- Duration: ~60ms
- Agent logs: healthy, no issues

---

### ✅ Normal — Get one product
```
/api/demo/products?id=1
/api/demo/products?id=3
```
- Returns a single product
- Status: `200`
- Agent logs: healthy

---

### ⚠️ Not Found — Handled 404 (not a crash)
```
/api/demo/products?id=999
```
- Product does not exist → returns a clean error message
- Status: `404`
- This is a **handled** error — the developer intentionally returned 404
- Agent logs it as a client error, NOT a crash

---

### 🐌 Slow — Buy product (normal but slow DB update)
```
/api/demo/products?id=1&buy=true
```
- Product exists → stock decremented → success
- Status: `200`
- Duration: ~80ms
- Hit **4 times** → agent starts tracking average duration

---

### 🔴 Server Crash — Buy product that doesn't exist (TypeError)
```
/api/demo/products?id=999&buy=true
```
- DB returns `null` for id=999
- Code tries to access `null.stock` → **TypeError thrown**
- Status: `500`
- Agent captures: `errorType: TypeError`, `errorMessage: Cannot read properties of null`

**Hit 5 times** (3 second gap between each hit).

After 3 hits the agent auto-triggers an investigation.

---

### 🔴 Server Crash — Memory overload (RangeError)
```
/api/demo/products?overstock=true
```
- Loads 500,000 order records into memory without pagination
- **RangeError thrown**
- Status: `500`
- Agent captures: `errorType: RangeError`, `errorMessage: Out of memory: attempted to process 500,000 records without pagination`

**Hit 5 times**.

---

## What to Check After Testing

### Request Logs
```
https://my-sanity-app.vercel.app/agent/logs
```
- Normal rows: white background
- Crash rows: **red background** with error type badge
- Columns: IP address, country, platform, browser, duration, error type + message

### API Health
```
https://my-sanity-app.vercel.app/agent/stats
```
- `/api/demo/products` shows 🔴 Critical after crashes
- Uptime % drops
- Response time bar turns red

### Issues
```
https://my-sanity-app.vercel.app/agent/issues
```
- Auto-detected issue for `/api/demo/products`
- Priority: High
- Status: Investigating

### Investigations (auto-triggered)
```
https://my-sanity-app.vercel.app/agent/investigations
```
Appears automatically after 3+ crashes. Each investigation shows:
- Source file: `app/api/demo/products/route.ts`
- Bottleneck operation: `db.products.decrementStock`
- Root cause: null dereference explanation
- Developer recommendation: add null check before accessing `.stock`
- Source code: the exact lines
- AI Diagnosis: Manus AI full analysis (Root Cause / Evidence / Source / Recommendation)

---

## Manual AI Investigation

1. Go to `https://my-sanity-app.vercel.app/agent`
2. Scroll to **AI Investigation**
3. Type: `/api/demo/products`
4. Click **Investigate API**
5. Watch results appear in ~2 seconds
6. AI Diagnosis appears in 10–60 seconds

---

## Full Test Flow (10 minutes)

```
1. Run migration       → /api/demo/migrate
2. Reset data          → /agent/logs → Reset All Data
3. Normal ×5           → /api/demo/products
4. Normal ×3           → /api/demo/products?id=1
5. Not found ×2        → /api/demo/products?id=999
6. Buy valid ×4        → /api/demo/products?id=1&buy=true
7. CRASH ×5            → /api/demo/products?id=999&buy=true  (3s gap between each)
8. CRASH ×5            → /api/demo/products?overstock=true
9. Check logs          → /agent/logs
10. Check issues       → /agent/issues
11. Check investigations → /agent/investigations → View details
12. Manual AI          → /agent → Investigate /api/demo/products
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Dashboard empty | Login at `/login` first |
| Investigation not appearing | Hit crash URL 5× with 3s gaps between hits |
| `column ip does not exist` | Run `/api/demo/migrate` once |
| AI Diagnosis not appearing | Wait up to 60 seconds — Manus AI is processing |
