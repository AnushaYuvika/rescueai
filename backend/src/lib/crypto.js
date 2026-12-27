const crypto = require('crypto');

// The per-conversation TMS key (used by evaluation) is stored encrypted so a restart does not break
// an in-flight conversation, and so it never appears in plain text in the database.
function secret() {
  const s = process.env.APP_SECRET || process.env.JWT_SECRET || 'dev-only-secret-change-me';
  return crypto.createHash('sha256').update(s).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

function decrypt(payload) {
  if (!payload) return null;
  try {
    const [iv, tag, enc] = payload.split('.').map((p) => Buffer.from(p, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', secret(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function randomToken(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

module.exports = { encrypt, decrypt, sha256, randomToken };
