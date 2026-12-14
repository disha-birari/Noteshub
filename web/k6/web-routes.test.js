import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import { BASE_URL, CORE_ROUTES, PWA_ASSETS, getProfileOptions } from './config.js';

const pageTtfb = new Trend('noteshub_page_ttfb_ms', true);
const assetTtfb = new Trend('noteshub_pwa_asset_ms', true);
const routeOk = new Rate('noteshub_route_ok');

export const options = getProfileOptions({
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1500', 'p(99)<3000'],
    checks: ['rate>0.99'],
    noteshub_route_ok: ['rate>0.99'],
    noteshub_page_ttfb_ms: ['p(95)<1200'],
  },
});

export default function () {
  group('Core App Routes', () => {
    for (const route of CORE_ROUTES) {
      const res = http.get(`${BASE_URL}${route.path}`, {
        tags: { route: route.name, kind: 'page' },
      });
      const ok = check(res, {
        [`${route.name} status is 200`]: (r) => r.status === 200,
        [`${route.name} has HTML body`]: (r) => Boolean(r.body && r.body.includes('<html')),
      });
      pageTtfb.add(res.timings.waiting, { route: route.name });
      routeOk.add(ok);
    }
  });

  group('PWA & Worker Assets', () => {
    for (const asset of PWA_ASSETS) {
      const res = http.get(`${BASE_URL}${asset.path}`, {
        tags: { route: asset.name, kind: 'asset' },
      });
      const ok = check(res, {
        [`${asset.name} status is 200`]: (r) => r.status === 200,
        [`${asset.name} non-empty`]: (r) => Boolean(r.body && r.body.length > 0),
      });
      assetTtfb.add(res.timings.waiting, { route: asset.name });
      routeOk.add(ok);
    }
  });

  sleep(1);
}
