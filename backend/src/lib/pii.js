// PII masking for anything that leaves the process (LLM prompts) or is written to logs.
// Phone numbers, e-mails, ID numbers, pincodes, house/flat numbers and known names are removed.

const PHONE = /(?:\+?91[\s-]?|0)?[6-9]\d{9}\b/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const AADHAAR = /\b\d{4}\s?\d{4}\s?\d{4}\b/g;
const PINCODE = /\b[1-9]\d{4,5}\b/g;
const LONG_NUMBER = /\b\d{3,}\b/g;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Mask personal data in free text.
 * @param {string} text
 * @param {{names?: string[], aggressive?: boolean}} [opts] aggressive also masks every number
 */
function maskPII(text, opts = {}) {
  let out = String(text ?? '');
  out = out.replace(EMAIL, '[EMAIL]').replace(PHONE, '[PHONE]').replace(AADHAAR, '[ID]');
  out = out.replace(PINCODE, '[PIN]');
  if (opts.aggressive) out = out.replace(LONG_NUMBER, '[NUM]').replace(/\b\d+\b/g, '[NUM]');
  for (const name of opts.names || []) {
    if (name && name.trim().length > 1) {
      out = out.replace(new RegExp(escapeRegExp(name.trim()), 'gi'), '[NAME]');
    }
  }
  return out;
}

/** Last four digits only, for display in the ops console. */
function maskPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '';
  return `${'•'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

/** Recursively mask strings inside a loggable value. */
function maskDeep(value, depth = 0) {
  if (depth > 4) return '[…]';
  if (typeof value === 'string') return maskPII(value);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => maskDeep(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/phone|address|line1|landmark|name|authorization|api_?key|token|text|message/i.test(k)) {
        out[k] = typeof v === 'string' ? '[REDACTED]' : '[…]';
      } else {
        out[k] = maskDeep(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

module.exports = { maskPII, maskPhone, maskDeep };
