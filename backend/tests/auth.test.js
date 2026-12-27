const test = require('node:test');
const assert = require('node:assert');

process.env.LOG_LEVEL = 'silent';
process.env.APP_SECRET = 'auth-test-secret';
process.env.OPS_API_KEY = 'admin-key-for-tests';

const { signToken, verifyToken } = require('../src/lib/crypto');
const app = require('../src/app');

let server;
let base;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
// Close keep-alive connections from fetch first, then wait for the server, so the runner can exit cleanly.
test.after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
});

const ping = (headers = {}) => fetch(`${base}/api/ops/ping`, { headers });
const login = () => fetch(`${base}/api/auth/demo`, { method: 'POST' });

test('no credentials: 401', async () => {
  assert.equal((await ping()).status, 401);
});

test('admin key still works and reports role admin', async () => {
  const r = await ping({ 'x-ops-api-key': 'admin-key-for-tests' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).role, 'admin');
  assert.equal((await ping({ 'x-ops-api-key': 'wrong' })).status, 401);
});

test('demo login needs no key and the session works as role demo', async () => {
  const r = await login();
  assert.equal(r.status, 200);
  const { token, role, expiresInMinutes } = await r.json();
  assert.equal(role, 'demo');
  assert.ok(expiresInMinutes >= 60);
  const p = await ping({ 'x-demo-token': token });
  assert.equal(p.status, 200);
  assert.equal((await p.json()).role, 'demo');
});

test('forged, tampered and expired demo tokens are rejected', async () => {
  const { token } = await (await login()).json();
  const [body, sig] = token.split('.');
  assert.equal((await ping({ 'x-demo-token': `${body}.${sig.slice(0, -2)}xx` })).status, 401);
  const forged = Buffer.from(JSON.stringify({ role: 'admin', exp: Date.now() + 1e9 })).toString('base64url');
  assert.equal((await ping({ 'x-demo-token': `${forged}.${sig}` })).status, 401);
  const expired = signToken({ role: 'demo' }, -1000);
  assert.equal(verifyToken(expired), null);
  assert.equal((await ping({ 'x-demo-token': expired })).status, 401);
});

test('a token can only ever grant the demo role, even if it is correctly signed as admin', async () => {
  const t = signToken({ role: 'admin' }, 60000);
  assert.ok(verifyToken(t), 'the signature itself is valid');
  assert.equal((await ping({ 'x-demo-token': t })).status, 401, 'but the middleware only honours role "demo"');
});

test('demo login can be switched off', async () => {
  process.env.DEMO_LOGIN = 'false';
  try {
    assert.equal((await login()).status, 404);
    const t = signToken({ role: 'demo' }, 60000);
    assert.equal((await ping({ 'x-demo-token': t })).status, 401);
  } finally {
    delete process.env.DEMO_LOGIN;
  }
});

test('per-IP limit on demo sessions', async () => {
  let last;
  for (let i = 0; i < 35; i += 1) last = await login();
  assert.equal(last.status, 429);
});
