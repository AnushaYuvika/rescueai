// All delivery dates are IST calendar dates ("YYYY-MM-DD").
const IST = 'Asia/Kolkata';

function istDate(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]));
  return `${v.year}-${v.month}-${v.day}`;
}

function toUtc(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDays(dateStr, n) {
  const d = toUtc(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diffDays(a, b) {
  return Math.round((toUtc(a) - toUtc(b)) / 86400000);
}

/** 0 = Sunday */
function weekday(dateStr) {
  return toUtc(dateStr).getUTCDay();
}

function isValidDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return toUtc(dateStr).toISOString().slice(0, 10) === dateStr;
}

/** Checks the TMS re-attempt window: today to 3 days ahead, no Sundays. */
function validateReattemptDate(dateStr, today) {
  if (!isValidDate(dateStr)) return { ok: false, reason: 'INVALID' };
  const diff = diffDays(dateStr, today);
  if (diff < 0) return { ok: false, reason: 'PAST' };
  if (diff > 3) return { ok: false, reason: 'RANGE' };
  if (weekday(dateStr) === 0) return { ok: false, reason: 'SUNDAY' };
  return { ok: true };
}

/** First valid re-attempt date on or after `from` inside the window, or null. */
function nextValidDate(from, today) {
  for (let i = 0; i <= 3; i += 1) {
    const d = addDays(today, i);
    if (diffDays(d, from) >= 0 && validateReattemptDate(d, today).ok) return d;
  }
  return null;
}

/** Valid dates inside the window, used to suggest alternatives. */
function validWindow(today) {
  const out = [];
  for (let i = 0; i <= 3; i += 1) {
    const d = addDays(today, i);
    if (validateReattemptDate(d, today).ok) out.push(d);
  }
  return out;
}

module.exports = {
  istDate,
  addDays,
  diffDays,
  weekday,
  isValidDate,
  validateReattemptDate,
  nextValidDate,
  validWindow,
};
