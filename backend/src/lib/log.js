const { maskDeep, maskPII } = require('./pii');

// Every log line passes through the PII masker. Never call console.* directly with customer data.
function fmt(args) {
  return args.map((a) => (typeof a === 'string' ? maskPII(a) : maskDeep(a)));
}

const quiet = () => process.env.LOG_LEVEL === 'silent';

module.exports = {
  info: (...a) => !quiet() && console.log(...fmt(a)),
  warn: (...a) => !quiet() && console.warn(...fmt(a)),
  error: (...a) => !quiet() && console.error(...fmt(a)),
};
