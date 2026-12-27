const crypto = require('crypto');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Ops console requests carry the shared key in x-ops-api-key. The key is typed into the login screen
// and kept in the browser session; it is never compiled into the frontend bundle.
function requireOpsKey(req, res, next) {
  const expected = process.env.OPS_API_KEY;
  if (!expected) return res.status(500).json({ success: false, message: 'Operations API key is not configured' });
  const provided = req.headers['x-ops-api-key'];
  if (!provided || !safeEqual(provided, expected)) return res.status(401).json({ success: false, message: 'Unauthorized' });
  next();
}

module.exports = { requireOpsKey };
