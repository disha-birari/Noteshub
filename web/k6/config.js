export const BASE_URL = (__ENV.BASE_URL || 'https://dishas-project.web.app').replace(/\/+$/, '');

export const SUPABASE_URL = (
  __ENV.SUPABASE_URL || 'https://aontvrhohiksqvllhnbi.supabase.co'
).replace(/\/+$/, '');

export const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || '';
export const FIREBASE_ID_TOKEN = __ENV.FIREBASE_ID_TOKEN || '';

export const PROFILE = (__ENV.PROFILE || 'smoke').toLowerCase();

export const CORE_ROUTES = [
  { name: 'home', path: '/' },
  { name: 'auth', path: '/auth' },
  { name: 'dashboard', path: '/dashboard' },
  { name: 'ai_assistant', path: '/dashboard/ai' },
  { name: 'study_planner', path: '/dashboard/planner' },
  { name: 'focus_space', path: '/dashboard/focus' },
  { name: 'library', path: '/dashboard/library' },
  { name: 'doc_viewer', path: '/dashboard/viewer' },
  { name: 'performance', path: '/dashboard/performance' },
  { name: 'circles', path: '/dashboard/circles' },
  { name: 'saved_notes', path: '/dashboard/saved' },
];

export const PWA_ASSETS = [
  { name: 'manifest', path: '/manifest.webmanifest' },
  { name: 'service_worker', path: '/sw.js' },
  { name: 'pdf_worker', path: '/pdf.worker.min.mjs' },
];

/**
 * Returns k6 options (VUs/stages) for the selected load profile:
 * - smoke: quick sanity check (2 VUs, 15s)
 * - load: normal steady traffic (ramp to 15 VUs over 1m15s)
 * - stress: high concurrency ramp (up to 40 VUs over 1m40s)
 * - spike: sudden burst (5 -> 50 -> 5 VUs over 1m)
 */
export function getProfileOptions(extra = {}) {
  let profileConfig;
  switch (PROFILE) {
    case 'load':
      profileConfig = {
        stages: [
          { duration: '15s', target: 10 },
          { duration: '45s', target: 15 },
          { duration: '15s', target: 0 },
        ],
      };
      break;
    case 'stress':
      profileConfig = {
        stages: [
          { duration: '20s', target: 15 },
          { duration: '30s', target: 30 },
          { duration: '30s', target: 40 },
          { duration: '20s', target: 0 },
        ],
      };
      break;
    case 'spike':
      profileConfig = {
        stages: [
          { duration: '10s', target: 5 },
          { duration: '15s', target: 50 },
          { duration: '25s', target: 50 },
          { duration: '10s', target: 0 },
        ],
      };
      break;
    case 'smoke':
    default:
      profileConfig = {
        vus: 2,
        duration: '15s',
      };
      break;
  }

  return Object.assign({}, profileConfig, extra);
}
