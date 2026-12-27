const crypto = require('crypto');
const { signToken, verifyToken, sha256 } = require('../lib/crypto');

// Two ways into the ops API:
//   admin: the shared ops key in x-ops-api-key (staff)
//   demo : a signed, expiring token from POST /api/auth/demo in x-demo-token (judges, trials)
// Neither is ever compiled into the frontend bundle. Demo sessions are rate limited (see quota).

const DEMO_TTL_MS = 12 * 60 * 60 * 1000;
const demoEnabled = () => process.env.DEMO_LOGIN !== 'false';

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function requireOpsKey(req, res, next) {
  const expected = process.env.OPS_API_KEY;
  const key = req.headers['x-ops-api-key'];
  if (key && expected && safeEqual(key, expected)) {
    req.auth = { role: 'admin', id: 'admin' };
    return next();
  }
  const demo = demoEnabled() ? verifyToken(req.headers['x-demo-token']) : null;
  if (demo?.role === 'demo') {
    req.auth = { role: 'demo', id: sha256(req.headers['x-demo-token']).slice(0, 12) };
    return next();
  }
  if (!expected && !demoEnabled()) return res.status(500).json({ success: false, message: 'Operations API key is not configured' });
  return res.status(401).json({ success: false, message: 'Unauthorized' });
}

// Mint a demo session. Limited per IP so it cannot be used to flood the sandbox.
const mints = new Map();
function demoLogin(req, res) {
  if (!demoEnabled()) return res.status(404).json({ success: false, message: 'Demo login is disabled' });
  const now = Date.now();
  const list = (mints.get(req.ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (list.length >= 30) return res.status(429).json({ success: false, message: 'Too many demo sessions from this address. Try again later.' });
  list.push(now);
  mints.set(req.ip, list);
  res.json({ success: true, role: 'demo', token: signToken({ role: 'demo' }, DEMO_TTL_MS), expiresInMinutes: DEMO_TTL_MS / 60000 });
}

// Per-session quota for actions that create sandbox traffic. Admins are unlimited.
const usage = new Map();
function quota(req, key, max, perMs = 60 * 60 * 1000) {
  if (req.auth?.role !== 'demo') return true;
  const k = `${req.auth.id}:${key}`;
  const now = Date.now();
  const list = (usage.get(k) || []).filter((t) => now - t < perMs);
  if (list.length >= max) return false;
  list.push(now);
  usage.set(k, list);
  return true;
}

module.exports = { requireOpsKey, demoLogin, quota };
