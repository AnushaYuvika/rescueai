const test = require('node:test');
const assert = require('node:assert');
const { createTmsClient, RateLimiter } = require('../src/tms/client');
const { createMockTms } = require('./helpers/mockTms');
const { addDays, istDate } = require('../src/lib/time');

process.env.LOG_LEVEL = 'silent';

// Drop keep-alive sockets before closing so the test process can exit by itself.
const closeServer = (s) => { s.closeAllConnections?.(); s.close(); };

async function setup(opts, clientOpts = {}) {
  const mock = createMockTms(opts);
  const { server, url } = await mock.start();
  const client = createTmsClient({ baseURL: url, defaultKey: 'k1', backoffBaseMs: 1, sleep: () => Promise.resolve(), ...clientOpts });
  return { mock, server, client };
}
const nextWeekday = () => { for (let i = 1; i <= 3; i += 1) { const d = addDays(istDate(), i); if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) return d; } };

test('retries 5xx with the same request and succeeds', async () => {
  const { mock, server, client } = await setup({ failRate: 0.6, seed: 7 });
  mock.addNdr({ awb: 'A1' });
  const ndr = await client.getNdrByAwb('A1');
  assert.equal(ndr.awb, 'A1');
  assert.ok(client.stats.retries > 0, 'expected at least one retry');
  closeServer(server);
});

test('lost response on a write does not double-book (same Idempotency-Key on retry)', async () => {
  const { mock, server, client } = await setup({ lostResponseRate: 0.7, seed: 3 }, { timeoutMs: 2000 });
  mock.addNdr({ awb: 'A2' });
  const date = nextWeekday();
  for (let i = 0; i < 5; i += 1) {
    await client.reattempt('A2', { date, slot: 'morning' }, { idempotencyKey: `conv:reattempt:${date}:morning:${i}` });
  }
  // Each logical write used its own key. The point: every key was applied exactly once even though
  // many responses were lost and retried.
  assert.equal(mock.state.writeCalls, 5);
  const events = mock.state.shipments.get('A2').timeline.filter((t) => t.event === 'REATTEMPT_SCHEDULED');
  assert.equal(events.length, 5);
  closeServer(server);
});

test('one logical write retried many times creates exactly one timeline event', async () => {
  const { mock, server, client } = await setup({ lostResponseRate: 0.8, seed: 11 }, { timeoutMs: 2000, maxRetries: 40 });
  mock.addNdr({ awb: 'A3' });
  const date = nextWeekday();
  await client.reattempt('A3', { date, slot: 'evening' }, { idempotencyKey: 'conv1:reattempt' });
  await client.reattempt('A3', { date, slot: 'evening' }, { idempotencyKey: 'conv1:reattempt' }); // replay
  const events = mock.state.shipments.get('A3').timeline.filter((t) => t.event === 'REATTEMPT_SCHEDULED');
  assert.equal(events.length, 1);
  closeServer(server);
});

test('walks every page (pagination) without duplicates', async () => {
  const { mock, server, client } = await setup({});
  for (let i = 0; i < 120; i += 1) mock.addNdr({ awb: `P${i}` });
  const all = await client.listAllNdrs({ perPage: 50 });
  assert.equal(all.length, 120);
  assert.equal(new Set(all.map((n) => n.awb)).size, 120);
  closeServer(server);
});

test('honours 429 Retry-After instead of failing', async () => {
  const { mock, server, client } = await setup({ rateLimit: 3, rateWindowMs: 400 }, { limiter: new RateLimiter({ limit: 1000 }) });
  mock.addNdr({ awb: 'R1' });
  for (let i = 0; i < 6; i += 1) await client.getShipment('R1');
  assert.ok(client.stats.rateLimited > 0);
  closeServer(server);
});

test('client limiter never sends more than 30 requests in any 60s window', async () => {
  let clock = 0;
  const sent = [];
  const limiter = new RateLimiter({ limit: 27, windowMs: 60000, now: () => clock, sleep: async (ms) => { clock += ms; } });
  const fetchImpl = async () => { sent.push(clock); return { status: 200, ok: true, headers: new Map(), text: async () => '{}' }; };
  const client = createTmsClient({ baseURL: 'http://tms.test', defaultKey: () => 'k', limiter, fetchImpl });
  for (let i = 0; i < 100; i += 1) await client.getShipment('X');
  for (let i = 0; i < sent.length; i += 1) {
    const inWindow = sent.filter((t) => t >= sent[i] && t < sent[i] + 60000).length;
    assert.ok(inWindow <= 30, `window starting at ${sent[i]}ms had ${inWindow} requests`);
  }
  assert.equal(sent.length, 100);
});

test('each API key has its own rate window', async () => {
  let clock = 0;
  const limiter = new RateLimiter({ limit: 2, windowMs: 1000, now: () => clock, sleep: async (ms) => { clock += ms; } });
  await limiter.acquire('a'); await limiter.acquire('a'); await limiter.acquire('b'); await limiter.acquire('b');
  assert.equal(clock, 0, 'second key must not wait for the first');
});
test('POST without a key is sent with a generated Idempotency-Key and retried safely', async () => {
  const { mock, server, client } = await setup({ lostResponseRate: 0.7, seed: 5 }, { timeoutMs: 2000 });
  mock.addNdr({ awb: 'A4' });
  await client.optOut('A4', {});
  assert.equal(mock.state.writeCalls, 1);
  closeServer(server);
});

test('a 422 from the TMS is surfaced, not retried', async () => {
  const { mock, server, client } = await setup({});
  mock.addNdr({ awb: 'A5' });
  await assert.rejects(() => client.updateAddress('A5', { line1: 'x', landmark: 'y', city: 'z', pincode: '41102' }), (e) => e.status === 422 && e.code === 'BAD_PINCODE');
  assert.equal(client.stats.retries, 0);
  closeServer(server);
});


