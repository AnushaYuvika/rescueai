// In-memory stand-in for the TMS adapter used by the dialog engine. It enforces the same rules as the
// sandbox (re-attempt window, no Sundays, 6-digit pincodes) and records every write for scoring.

const { validateReattemptDate } = require('../lib/time');

class FakeTmsError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function createFakeTms({ today, unserviceable = ['999999'] } = {}) {
  const writes = [];
  const seenKeys = new Map();
  return {
    writes,
    async checkPincode(pin) {
      const valid = /^[1-9]\d{5}$/.test(pin);
      return { pincode: pin, valid, serviceable: valid && !unserviceable.includes(pin) };
    },
    async write(kind, payload, key) {
      if (seenKeys.has(key)) return seenKeys.get(key); // idempotent replay
      if (kind === 'reattempt') {
        const v = validateReattemptDate(payload.date, today);
        if (!v.ok) throw new FakeTmsError(422, v.reason, `Invalid date: ${v.reason}`);
      }
      if (kind === 'address' && !/^[1-9]\d{5}$/.test(payload.pincode || '')) {
        throw new FakeTmsError(422, 'BAD_PINCODE', 'pincode must be 6 digits');
      }
      const result = kind === 'prepaid' ? { payment_link: 'https://pay.dellivery.example/TEST' } : { ok: true };
      writes.push({ kind, payload, key });
      seenKeys.set(key, result);
      return result;
    },
  };
}

module.exports = { createFakeTms, FakeTmsError };
