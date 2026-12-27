const crypto = require('crypto');
const log = require('../lib/log');

class TmsError extends Error {
  constructor(message, { status = null, code = null, body = null, retriable = false } = {}) {
    super(message);
    this.name = 'TmsError';
    this.status = status;
    this.code = code;
    this.body = body;
    this.retriable = retriable;
  }
}

/**
 * Sliding-window limiter, one window per API key. The TMS allows 30 requests per minute per key, so
 * we stay at 27 and let bursts through instead of spacing every call (keeps conversations snappy).
 */
class RateLimiter {
  constructor({ limit = 27, windowMs = 60000, now = () => Date.now(), sleep } = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.buckets = new Map();
  }

  bucket(key) {
    let b = this.buckets.get(key);
    if (!b) {
      b = { hits: [], blockedUntil: 0, chain: Promise.resolve() };
      this.buckets.set(key, b);
    }
    return b;
  }

  /** Server told us to back off (429 + Retry-After). */
  penalize(key, ms) {
    const b = this.bucket(key);
    b.blockedUntil = Math.max(b.blockedUntil, this.now() + ms);
  }

  acquire(key) {
    const b = this.bucket(key);
    const run = b.chain.then(async () => {
      for (;;) {
        const t = this.now();
        b.hits = b.hits.filter((h) => t - h < this.windowMs);
        const wait = Math.max(
          b.blockedUntil - t,
          b.hits.length >= this.limit ? b.hits[0] + this.windowMs - t : 0,
        );
        if (wait <= 0) break;
        await this.sleep(wait + 5);
      }
      b.hits.push(this.now());
    });
    b.chain = run.catch(() => {});
    return run;
  }
}

function createTmsClient(options = {}) {
  const {
    baseURL = process.env.TMS_BASE_URL,
    defaultKey = () => process.env.TMS_API_KEY,
    timeoutMs = Number(process.env.TMS_TIMEOUT_MS) || 10000,
    maxRetries = Number(process.env.TMS_MAX_RETRIES) || 5,
    max429Waits = 8,
    backoffBaseMs = Number(process.env.TMS_BACKOFF_BASE_MS) || 250,
    fetchImpl = (...a) => fetch(...a),
    limiter = new RateLimiter(),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = options;

  const stats = { requests: 0, retries: 0, rateLimited: 0, serverErrors: 0, networkErrors: 0, failures: 0 };

  function backoff(attempt) {
    const exp = Math.min(backoffBaseMs * 2 ** attempt, 4000);
    return exp / 2 + Math.random() * (exp / 2);
  }

  /**
   * @param {'GET'|'POST'} method
   * @param {string} path
   * @param {{params?: object, body?: object, apiKey?: string, idempotencyKey?: string}} [opts]
   */
  async function request(method, path, opts = {}) {
    const key = opts.apiKey || (typeof defaultKey === 'function' ? defaultKey() : defaultKey);
    if (!key) throw new TmsError('No TMS API key configured', { code: 'NO_KEY' });
    if (!baseURL) throw new TmsError('TMS base URL not configured', { code: 'NO_BASE_URL' });

    const url = new URL(path, baseURL);
    for (const [k, v] of Object.entries(opts.params || {})) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
    const isWrite = method !== 'GET';
    // One key per logical write, reused by every retry, so a lost response can never double-book.
    if (isWrite) headers['Idempotency-Key'] = opts.idempotencyKey || crypto.randomUUID();

    let attempt = 0;
    let waits429 = 0;
    for (;;) {
      await limiter.acquire(key);
      stats.requests += 1;
      let res;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          res = await fetchImpl(url, {
            method,
            headers,
            body: isWrite ? JSON.stringify(opts.body || {}) : undefined,
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        // Timeout or connection reset: the write may or may not have been applied. Retrying with
        // the same Idempotency-Key is safe by contract.
        stats.networkErrors += 1;
        if (attempt >= maxRetries) {
          stats.failures += 1;
          throw new TmsError(`TMS unreachable: ${err.name}`, { code: 'NETWORK', retriable: true });
        }
        attempt += 1;
        stats.retries += 1;
        await sleep(backoff(attempt));
        continue;
      }

      if (res.status === 429) {
        stats.rateLimited += 1;
        const ra = Number(res.headers.get('retry-after'));
        const waitMs = Math.min((Number.isFinite(ra) && ra > 0 ? ra : 2) * 1000, 60000);
        limiter.penalize(key, waitMs);
        if (waits429 >= max429Waits) {
          stats.failures += 1;
          throw new TmsError('TMS rate limit exceeded', { status: 429, code: 'RATE_LIMITED', retriable: true });
        }
        waits429 += 1;
        continue;
      }

      if (res.status >= 500) {
        stats.serverErrors += 1;
        if (attempt >= maxRetries) {
          stats.failures += 1;
          throw new TmsError(`TMS error ${res.status}`, { status: res.status, code: 'SERVER', retriable: true });
        }
        attempt += 1;
        stats.retries += 1;
        log.warn(`TMS ${method} ${path.replace(/\/[^/]*$/, '/…')} -> ${res.status}, retry ${attempt}/${maxRetries}`);
        await sleep(backoff(attempt));
        continue;
      }

      let data = null;
      const raw = await res.text();
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch {
          data = { raw };
        }
      }
      if (!res.ok) {
        throw new TmsError(data?.error?.message || `TMS error ${res.status}`, {
          status: res.status,
          code: data?.error?.code || `HTTP_${res.status}`,
          body: data,
        });
      }
      return data;
    }
  }

  const enc = encodeURIComponent;

  return {
    stats,
    limiter,
    request,

    /** One page of NDRs. */
    listNdrs: ({ status = 'open', page = 1, perPage = 50, awb, apiKey } = {}) =>
      request('GET', '/v1/ndr', { params: { status, page, per_page: perPage, awb }, apiKey }),

    /** Walks next_page until null. Tolerates duplicates across pages. */
    async listAllNdrs({ status = 'open', perPage = 50, apiKey, maxPages = 200, onPage } = {}) {
      const seen = new Map();
      let page = 1;
      let pages = 0;
      while (page && pages < maxPages) {
        const res = await request('GET', '/v1/ndr', { params: { status, page, per_page: perPage }, apiKey });
        for (const n of res?.data || []) seen.set(n.ndr_id, n);
        pages += 1;
        if (onPage) await onPage(res, pages);
        const next = res?.next_page;
        page = next === null || next === undefined || next === false ? null : Number(next);
        if (page !== null && (!Number.isInteger(page) || page < 1)) {
          throw new TmsError('Invalid next_page from TMS', { code: 'BAD_PAGINATION' });
        }
      }
      return [...seen.values()];
    },

    async getNdrByAwb(awb, { apiKey, status } = {}) {
      const res = await request('GET', '/v1/ndr', { params: { awb, status }, apiKey });
      return (res?.data || [])[0] || null;
    },

    getShipment: (awb, apiKey) => request('GET', `/v1/shipments/${enc(awb)}`, { apiKey }),
    checkPincode: (pincode, apiKey) => request('GET', `/v1/pincodes/${enc(pincode)}`, { apiKey }),

    reattempt: (awb, { date, slot, note }, { apiKey, idempotencyKey } = {}) =>
      request('POST', `/v1/shipments/${enc(awb)}/reattempt`, { body: { date, slot, note }, apiKey, idempotencyKey }),
    updateAddress: (awb, { line1, landmark, city, pincode }, { apiKey, idempotencyKey } = {}) =>
      request('POST', `/v1/shipments/${enc(awb)}/address`, {
        body: { line1, landmark, city, pincode },
        apiKey,
        idempotencyKey,
      }),
    switchToPrepaid: (awb, { apiKey, idempotencyKey } = {}) =>
      request('POST', `/v1/shipments/${enc(awb)}/payment-mode`, { body: { mode: 'prepaid' }, apiKey, idempotencyKey }),
    confirmRto: (awb, { reason }, { apiKey, idempotencyKey } = {}) =>
      request('POST', `/v1/shipments/${enc(awb)}/rto`, { body: { reason }, apiKey, idempotencyKey }),
    optOut: (awb, { apiKey, idempotencyKey } = {}) =>
      request('POST', `/v1/shipments/${enc(awb)}/opt-out`, { body: {}, apiKey, idempotencyKey }),
    registerWebhook: (url, { apiKey } = {}) =>
      request('POST', '/v1/webhooks', { body: { url }, apiKey, idempotencyKey: `webhook-${url}` }),
    createSandboxNdr: (body, apiKey) => request('POST', '/v1/sandbox/ndr', { body, apiKey }),
  };
}

let shared = null;
function getTmsClient() {
  if (!shared) shared = createTmsClient();
  return shared;
}

module.exports = { createTmsClient, getTmsClient, RateLimiter, TmsError };

