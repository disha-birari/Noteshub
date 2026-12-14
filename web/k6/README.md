# Noteshub k6 Load & Performance Tests

Load, stress, spike, and Edge Function tests for **Noteshub** using [Grafana k6](https://k6.io/).

## Prerequisites
- `k6` installed (`k6 version` — already installed on this machine via Chocolatey).

## Quick Commands (run from `web/`)

```bash
# 1. Smoke test (2 VUs, 15s) against live Firebase Hosting
npm run k6:smoke

# 2. Load test (ramp up to 15 VUs)
npm run k6:load

# 3. Stress test (ramp up to 40 VUs)
npm run k6:stress

# 4. Supabase Edge Functions CORS + Auth Guard check
npm run k6:edge

# 5. Combined multi-scenario suite (Web + Edge Functions)
npm run k6:all
```

## Targeting Local Dev Server

```bash
k6 run -e BASE_URL=http://localhost:3000 -e PROFILE=smoke k6/web-routes.test.js
```

## Optional: Authenticated AI Gateway Load Test

Pass a valid Firebase ID token (and optionally `SUPABASE_ANON_KEY`) to include live authenticated `ai-gateway` chat calls:

```bash
k6 run -e FIREBASE_ID_TOKEN="<token>" -e SUPABASE_ANON_KEY="<anon_key>" k6/edge-functions.test.js
```
