import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import {
  FIREBASE_ID_TOKEN,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  getProfileOptions,
} from './config.js';

const edgeLatency = new Trend('noteshub_edge_duration_ms', true);

export const options = getProfileOptions({
  thresholds: {
    checks: ['rate>0.95'],
    noteshub_edge_duration_ms: ['p(95)<3000'],
  },
});

function buildHeaders(withAuth = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (SUPABASE_ANON_KEY) {
    headers.apikey = SUPABASE_ANON_KEY;
  }
  if (withAuth && FIREBASE_ID_TOKEN) {
    headers.Authorization = `Bearer ${FIREBASE_ID_TOKEN}`;
  }
  return headers;
}

export default function () {
  group('Edge Functions CORS & Auth Guard', () => {
    for (const fnName of ['ai-gateway', 'notes-storage']) {
      const url = `${SUPABASE_URL}/functions/v1/${fnName}`;

      const preflight = http.options(url, null, {
        tags: { fn: fnName, step: 'cors_preflight' },
      });
      check(preflight, {
        [`${fnName} OPTIONS returns 200/204`]: (r) => r.status === 200 || r.status === 204,
        [`${fnName} sets CORS origin header`]: (r) =>
          Boolean(r.headers['Access-Control-Allow-Origin'] || r.headers['access-control-allow-origin']),
      });
      edgeLatency.add(preflight.timings.duration, { fn: fnName, step: 'options' });

      const unauthRes = http.post(
        url,
        JSON.stringify({ action: 'generate', payload: { type: 'chat', message: 'ping' } }),
        {
          headers: buildHeaders(false),
          tags: { fn: fnName, step: 'auth_guard' },
        }
      );
      check(unauthRes, {
        [`${fnName} rejects unauthenticated POST with 401`]: (r) => r.status === 401,
      });
      edgeLatency.add(unauthRes.timings.duration, { fn: fnName, step: 'unauth' });
    }
  });

  if (FIREBASE_ID_TOKEN) {
    group('Authenticated AI Gateway (chat)', () => {
      const res = http.post(
        `${SUPABASE_URL}/functions/v1/ai-gateway`,
        JSON.stringify({
          action: 'generate',
          payload: {
            type: 'chat',
            message: 'Briefly define Big-O notation in 2 sentences.',
          },
        }),
        {
          headers: buildHeaders(true),
          tags: { fn: 'ai-gateway', step: 'authenticated_chat' },
        }
      );
      check(res, {
        'ai-gateway authenticated chat returns 200': (r) => r.status === 200,
        'ai-gateway returns result': (r) => {
          try {
            const body = r.json();
            return Boolean(body && body.result);
          } catch {
            return false;
          }
        },
      });
      edgeLatency.add(res.timings.duration, { fn: 'ai-gateway', step: 'chat' });
    });
  }

  sleep(1);
}
