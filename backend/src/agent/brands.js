// Per-brand configuration (G2): tone, allowed actions, languages. Defaults apply to every brand
// that has no override. Overrides are stored in MongoDB and editable from the ops console.

const ALL_ACTIONS = ['reattempt', 'address', 'prepaid', 'rto'];
const ALL_LANGS = ['English', 'Hindi', 'Hinglish', 'Tamil'];

const DEFAULTS = {
  tone: 'friendly',
  allowedActions: ALL_ACTIONS,
  languages: ALL_LANGS,
  reminderAfterMinutes: null,
};

// Sensible starting points so the demo shows differences between brands.
const SEEDS = {
  'Bombay Shaving Co': { tone: 'concise' },
  'Lenskart Lite': { tone: 'formal', allowedActions: ['reattempt', 'address', 'prepaid'] },
  'The Souled Store': { tone: 'friendly' },
  Plum: { tone: 'friendly' },
};

let overrides = new Map();

function sanitize(cfg = {}) {
  const out = {};
  if (['friendly', 'formal', 'concise'].includes(cfg.tone)) out.tone = cfg.tone;
  if (Array.isArray(cfg.allowedActions)) out.allowedActions = cfg.allowedActions.filter((a) => ALL_ACTIONS.includes(a));
  if (Array.isArray(cfg.languages)) {
    const l = cfg.languages.filter((x) => ALL_LANGS.includes(x));
    if (l.length) out.languages = l;
  }
  if (cfg.reminderAfterMinutes === null || (Number(cfg.reminderAfterMinutes) >= 1 && Number(cfg.reminderAfterMinutes) <= 1440)) {
    out.reminderAfterMinutes = cfg.reminderAfterMinutes === null ? null : Number(cfg.reminderAfterMinutes);
  }
  return out;
}

function getBrandConfig(brand) {
  return { ...DEFAULTS, ...(SEEDS[brand] || {}), ...(overrides.get(brand) || {}), brand };
}

function setOverrides(map) {
  overrides = map;
}

function setBrandOverride(brand, cfg) {
  const clean = sanitize(cfg);
  overrides.set(brand, { ...(overrides.get(brand) || {}), ...clean });
  return getBrandConfig(brand);
}

module.exports = { getBrandConfig, setOverrides, setBrandOverride, sanitize, ALL_ACTIONS, ALL_LANGS, DEFAULTS };
