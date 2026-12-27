import axios from 'axios';
import { setPhase, bumpAttempt, getStatus } from './status';

const base = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const KEY_STORE = 'rescueai.opsKey';

const DEMO_STORE = 'rescueai.demoToken';
export const getOpsKey = () => sessionStorage.getItem(KEY_STORE) || '';
export const setOpsKey = (k) => (k ? sessionStorage.setItem(KEY_STORE, k) : sessionStorage.removeItem(KEY_STORE));
const getDemoToken = () => sessionStorage.getItem(DEMO_STORE) || '';
export const isAuthed = () => Boolean(getOpsKey() || getDemoToken());
export const isDemo = () => !getOpsKey() && Boolean(getDemoToken());
export const logout = () => { sessionStorage.removeItem(KEY_STORE); sessionStorage.removeItem(DEMO_STORE); };

export const api = axios.create({ baseURL: base, timeout: 70000 });

api.interceptors.request.use((cfg) => {
  if (cfg.url?.startsWith('/api/ops')) {
    const key = getOpsKey();
    const demo = getDemoToken();
    if (key) cfg.headers['x-ops-api-key'] = key;
    else if (demo) cfg.headers['x-demo-token'] = demo;
  }
  return cfg;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WAKING = [502, 503, 504];
const MAX_WAKE_TRIES = 25; // ~75s of retrying

// A sleeping Render instance answers with a gateway error or drops the connection. Retry quietly
// and tell the UI, instead of showing the user a failed request.
api.interceptors.response.use(
  (res) => {
    if (getStatus().phase !== 'ready') setPhase('ready');
    return res;
  },
  async (error) => {
    const cfg = error.config;
    const status = error.response?.status;
    const unreachable = !error.response && error.code !== 'ERR_CANCELED';
    if (cfg && (unreachable || WAKING.includes(status))) {
      cfg.__tries = (cfg.__tries || 0) + 1;
      if (cfg.__tries <= MAX_WAKE_TRIES) {
        setPhase('waking');
        bumpAttempt();
        await sleep(3000);
        return api(cfg);
      }
      setPhase('down');
    }
    if (status === 401 && cfg?.url?.startsWith('/api/ops')) {
      logout();
      window.dispatchEvent(new Event('rescueai:logout'));
    }
    return Promise.reject(error);
  },
);

export const errMessage = (e, fallback = 'Something went wrong') =>
  e?.response?.data?.message || (e?.code === 'ERR_NETWORK' ? 'Cannot reach the server' : e?.message) || fallback;

/** Cheap health probe used by the wake-up banner. Does not go through the retrying interceptor. */
export async function pingHealth(timeout = 6000) {
  try {
    const r = await axios.get(`${base}/api/health`, { timeout });
    return r.status === 200 && r.data?.success === true;
  } catch {
    return false;
  }
}

// ---- endpoints ----------------------------------------------------------------------------------
/** Judges and trials: a signed 12-hour session, no ops key needed. */
export async function startDemoSession() {
  const r = await api.post('/api/auth/demo');
  sessionStorage.setItem(DEMO_STORE, r.data.token);
}

export const ops = {
  ping: () => api.get('/api/ops/ping'),
  metrics: (params) => api.get('/api/ops/metrics', { params }).then((r) => r.data.data),
  conversations: (params) => api.get('/api/ops/conversations', { params }).then((r) => r.data),
  conversation: (id) => api.get(`/api/ops/conversations/${id}`).then((r) => r.data),
  takeover: (id, author) => api.post(`/api/ops/conversations/${id}/takeover`, { author }).then((r) => r.data),
  reply: (id, text, author) => api.post(`/api/ops/conversations/${id}/reply`, { text, author }).then((r) => r.data),
  release: (id) => api.post(`/api/ops/conversations/${id}/release`).then((r) => r.data),
  resolve: (id, note) => api.post(`/api/ops/conversations/${id}/resolve`, { note }).then((r) => r.data),
  remind: (id) => api.post(`/api/ops/conversations/${id}/remind`).then((r) => r.data),
  escalate: (id) => api.post(`/api/ops/conversations/${id}/escalate`).then((r) => r.data),
  voiceStart: (id) => api.post(`/api/ops/conversations/${id}/voice/start`).then((r) => r.data),
  voiceTurn: (id, speech) => api.post(`/api/ops/conversations/${id}/voice/turn`, { speech }).then((r) => r.data),
  voiceEnd: (id, body) => api.post(`/api/ops/conversations/${id}/voice/end`, body).then((r) => r.data),
  shipmentTimeline: (awb) => api.get(`/api/ops/shipments/${encodeURIComponent(awb)}/timeline`).then((r) => r.data),
  ndrs: (params) => api.get('/api/ops/ndrs', { params }).then((r) => r.data),
  syncNdrs: (maxPages) => api.post('/api/ops/ndrs/sync', { maxPages }).then((r) => r.data),
  contact: (id) => api.post(`/api/ops/ndrs/${id}/contact`).then((r) => r.data),
  demoStart: (body) => api.post('/api/ops/demo/start', body).then((r) => r.data),
  brands: () => api.get('/api/ops/brands').then((r) => r.data),
  saveBrand: (brand, cfg) => api.put(`/api/ops/brands/${encodeURIComponent(brand)}`, cfg).then((r) => r.data),
  evalReport: () => api.get('/api/ops/eval-report').then((r) => r.data.data),
};

export const chatApi = {
  get: (id, token, after) => api.get(`/api/chat/${id}`, { params: { token, after } }).then((r) => r.data),
  send: (id, token, text) => api.post(`/api/chat/${id}/messages`, { token, text }).then((r) => r.data),
};


