import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import {
  BASE_URL,
  CORE_ROUTES,
  FIREBASE_ID_TOKEN,
  PWA_ASSETS,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './config.js';

const routeOk = new Rate('noteshub_route_ok');
const edgeOk = new Rate('noteshub_edge_ok');
const pageWait = new Trend('noteshub_page_ttfb_ms', true);

export const options = {
  scenarios: {
    web_browsing: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '10s', target: 5 },
        { duration: '20s', target: 5 },
        { duration: '10s', target: 0 },
      ],
      exec: 'browseWeb',
    },
    edge_guard: {
      executor: 'constant-vus',
      vus: 2,
      duration: '30s',
      exec: 'checkEdgeFunctions',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    noteshub_route_ok: ['rate>0.99'],
    noteshub_edge_ok: ['rate>0.95'],
  },
};

export function browseWeb() {
  const sampleRoutes = [CORE_ROUTES[0], CORE_ROUTES[2], CORE_ROUTES[3], CORE_ROUTES[4], PWA_ASSETS[0]];
  for (const target of sampleRoutes) {
    const res = http.get(`${BASE_URL}${target.path}`, {
      tags: { route: target.name },
    });
    const ok = check(res, {
      [`${target.name} 200`]: (r) => r.status === 200,
    });
    routeOk.add(ok);
    pageWait.add(res.timings.waiting, { route: target.name });
  }
  sleep(1);
}

export function checkEdgeFunctions() {
  const headers = { 'Content-Type': 'application/json' };
  if (SUPABASE_ANON_KEY) headers.apikey = SUPABASE_ANON_KEY;

  const preflight = http.options(`${SUPABASE_URL}/functions/v1/ai-gateway`);
  const guard = http.post(
    `${SUPABASE_URL}/functions/v1/ai-gateway`,
    JSON.stringify({ action: 'generate', payload: { type: 'chat', message: 'ping' } }),
    { headers }
  );

  const ok = check(preflight, { 'OPTIONS 200/204': (r) => r.status === 200 || r.status === 204 }) &&
    check(guard, { 'Unauth POST 401': (r) => r.status === 401 });
  edgeOk.add(ok);

  if (FIREBASE_ID_TOKEN) {
    const authRes = http.post(
      `${SUPABASE_URL}/functions/v1/ai-gateway`,
      JSON.stringify({
        action: 'generate',
        payload: { type: 'chat', message: 'Define binary search in one sentence.' },
      }),
      {
        headers: {
          ...headers,
          Authorization: `Bearer ${FIREBASE_ID_TOKEN}`,
        },
      }
    );
    edgeOk.add(check(authRes, { 'Auth AI chat 200': (r) => r.status === 200 }));
  }

  sleep(1);
}
