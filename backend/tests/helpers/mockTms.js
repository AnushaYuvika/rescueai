// A local TMS that behaves like the sandbox, including the nasty parts:
//  - random 500s before a request is handled
//  - "lost responses": the write IS applied, then the connection is dropped
//  - 429 + Retry-After above 30 requests per minute per key
//  - writes WITHOUT an Idempotency-Key are not deduplicated (like the real one)
const express = require('express');
const { validateReattemptDate, istDate } = require('../../src/lib/time');

function createMockTms({ failRate = 0, lostResponseRate = 0, rateLimit = 30, rateWindowMs = 60000, seed = 1 } = {}) {
  let rnd = seed;
  const random = () => { rnd = (rnd * 1664525 + 1013904223) % 4294967296; return rnd / 4294967296; };
  const state = { shipments: new Map(), ndrs: [], idem: new Map(), hits: new Map(), requests: 0, writeCalls: 0, config: { failRate, lostResponseRate, rateLimit, rateWindowMs } };

  function addNdr(n) {
    const awb = n.awb || `AWB${state.ndrs.length + 1}`;
    const ndr = {
      ndr_id: `NDR${awb}`, awb, brand: 'Wakefit', reason_code: 'CUSTOMER_NOT_REACHABLE', courier_remark: 'x', attempt_no: 2,
      attempted_at: new Date().toISOString(), payment_mode: 'COD', cod_amount: 399,
      customer: { name: 'Kavya Sharma', phone: '9167021521', preferred_language: null },
      address: { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' }, items: [], ...n,
    };
    state.ndrs.push(ndr);
    state.shipments.set(awb, {
      awb, brand: ndr.brand, status: 'NDR', payment_mode: 'COD', cod_amount: ndr.cod_amount, address: { ...ndr.address },
      next_attempt: null, opted_out: false, payment_link: null, timeline: [{ at: new Date().toISOString(), event: 'DELIVERY_FAILED', detail: ndr.reason_code }],
    });
    return ndr;
  }

  const app = express();
  app.use(express.json());

  app.use((req, res, next) => {
    state.requests += 1;
    const key = (req.headers.authorization || '').replace('Bearer ', '');
    if (!key) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
    const now = Date.now();
    const hits = (state.hits.get(key) || []).filter((t) => now - t < state.config.rateWindowMs);
    hits.push(now);
    state.hits.set(key, hits);
    if (hits.length > state.config.rateLimit) {
      res.set('Retry-After', '1');
      return res.status(429).json({ error: { code: 'RATE_LIMITED' } });
    }
    if (random() < state.config.failRate) return res.status(500).json({ error: { code: 'INTERNAL' } });
    next();
  });

  app.get('/v1/ndr', (req, res) => {
    let list = state.ndrs;
    if (req.query.awb) list = list.filter((n) => n.awb === req.query.awb);
    const per = Number(req.query.per_page) || 50;
    const page = Number(req.query.page) || 1;
    const slice = list.slice((page - 1) * per, page * per);
    res.json({ data: slice, page, next_page: page * per < list.length ? page + 1 : null });
  });
  app.get('/v1/shipments/:awb', (req, res) => {
    const s = state.shipments.get(req.params.awb);
    return s ? res.json(s) : res.status(404).json({ error: { code: 'NOT_FOUND' } });
  });
  app.get('/v1/pincodes/:pin', (req, res) => {
    const pin = req.params.pin;
    const valid = /^[1-9]\d{5}$/.test(pin);
    res.json({ pincode: pin, valid, serviceable: valid && pin !== '999999' });
  });

  function write(handler) {
    return (req, res) => {
      const s = state.shipments.get(req.params.awb);
      if (!s) return res.status(404).json({ error: { code: 'NOT_FOUND' } });
      const idem = req.headers['idempotency-key'];
      const cacheKey = idem && `${req.path}:${idem}`;
      let body;
      if (cacheKey && state.idem.has(cacheKey)) {
        body = state.idem.get(cacheKey);
      } else {
        const err = handler(s, req.body);
        if (err) return res.status(422).json({ error: err });
        state.writeCalls += 1;
        body = { ...s, timeline: undefined };
        if (cacheKey) state.idem.set(cacheKey, body);
      }
      if (random() < state.config.lostResponseRate) return req.socket.destroy(); // applied, response lost
      return res.json(body);
    };
  }
  const tl = (s, event, detail) => s.timeline.push({ at: new Date().toISOString(), event, detail });

  app.post('/v1/shipments/:awb/reattempt', write((s, b) => {
    const v = validateReattemptDate(b.date, istDate());
    if (!v.ok) return { code: v.reason, message: v.reason };
    if (!['morning', 'afternoon', 'evening'].includes(b.slot)) return { code: 'BAD_SLOT' };
    s.next_attempt = { date: b.date, slot: b.slot };
    s.status = 'REATTEMPT_SCHEDULED';
    tl(s, 'REATTEMPT_SCHEDULED', `${b.date} ${b.slot}`);
    return null;
  }));
  app.post('/v1/shipments/:awb/address', write((s, b) => {
    if (!/^[1-9]\d{5}$/.test(b.pincode || '')) return { code: 'BAD_PINCODE', message: 'pincode must be 6 digits' };
    s.address = { line1: b.line1, landmark: b.landmark, city: b.city, pincode: b.pincode };
    tl(s, 'ADDRESS_UPDATED', `${b.line1}, ${b.pincode}`);
    return null;
  }));
  app.post('/v1/shipments/:awb/payment-mode', write((s) => {
    s.payment_mode = 'PREPAID_PENDING';
    s.payment_link = `https://pay.dellivery.example/${s.awb}`;
    tl(s, 'PAYMENT_LINK_SENT', s.payment_link);
    return null;
  }));
  app.post('/v1/shipments/:awb/rto', write((s) => { s.status = 'RTO_CONFIRMED'; tl(s, 'RTO_CONFIRMED', ''); return null; }));
  app.post('/v1/shipments/:awb/opt-out', write((s) => { s.opted_out = true; tl(s, 'OPTED_OUT', ''); return null; }));
  app.post('/v1/sandbox/ndr', (req, res) => res.status(201).json(addNdr({ awb: `AWBX${state.ndrs.length + 1}`, reason_code: req.body.reason_code, customer: { name: req.body.customer_name || 'X', phone: '9167021521', preferred_language: req.body.language || null } })));

  return {
    app, state, addNdr,
    start() {
      return new Promise((resolve) => {
        const server = app.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
      });
    },
  };
}

module.exports = { createMockTms };

