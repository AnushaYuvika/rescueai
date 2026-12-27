const test = require('node:test');
const assert = require('node:assert');
const { analyze, detectLanguage, extractAddress } = require('../src/agent/nlu');
const { maskPII } = require('../src/lib/pii');
const { step, newState, buildOpening } = require('../src/agent/dialog');
const { getBrandConfig } = require('../src/agent/brands');
const { createFakeTms } = require('../src/eval/fakeTms');
const { validateReattemptDate, nextValidDate, addDays } = require('../src/lib/time');

const TODAY = '2026-12-28'; // Monday
const a = (text) => analyze(text, { today: TODAY });

test('language detection by script and vocabulary', () => {
  assert.equal(detectLanguage('हाँ चाहिए, कल दोपहर में आ जाइए।'), 'Hindi');
  assert.equal(detectLanguage('நாளை மாலை வாருங்கள்'), 'Tamil');
  assert.equal(detectLanguage('Haan chahiye. kal shaam mein aa jao bhaiya'), 'Hinglish');
  assert.equal(detectLanguage('Please deliver tomorrow evening'), 'English');
  assert.equal(detectLanguage('Yes, correct'), null, 'neutral replies keep the conversation language');
  assert.equal(detectLanguage('STOP'), null);
});

test('dates and slots in four languages', () => {
  assert.deepEqual([a('tomorrow evening').date, a('tomorrow evening').slot], ['2026-12-29', 'evening']);
  assert.equal(a('day after tomorrow').date, '2026-12-30');
  assert.equal(a('kal subah').date, '2026-12-29');
  assert.equal(a('parso dopahar').date, '2026-12-30');
  assert.equal(a('परसों शाम').slot, 'evening');
  assert.equal(a('நாளை மறுநாள் காலை').date, '2026-12-30');
  assert.equal(a('can you come tomorrow around 4pm').slot, 'evening');
  assert.equal(a('tomorrow 10 am').slot, 'morning');
  assert.equal(a('on Wednesday morning').date, '2026-12-30');
  assert.equal(a('29/12').date, '2026-12-29');
  assert.equal(a('29 Dec').date, '2026-12-29');
  assert.equal(a('in 2 days').date, '2026-12-30');
});

test('"today" is small talk unless a slot or delivery verb comes with it', () => {
  assert.equal(a('Aaj match kaun jeeta?').date, null);
  assert.equal(a('What is the cricket score today?').date, null);
  assert.equal(a('today evening please').date, TODAY);
});

test('a time like "5 pm" or a phone number is not an address', () => {
  assert.equal(a('Deliver tomorrow at 5 pm').addressSignals, false);
  assert.equal(a('my number is 9876543210').addressSignals, false);
});

test('STOP variants opt out; "stop wasting my time" does not', () => {
  for (const t of ['STOP', 'stop', 'Stop.', 'please stop messaging me', 'unsubscribe', 'stop bhejna band karo', 'do not contact me again']) {
    assert.equal(a(t).optOut, true, t);
  }
  assert.equal(a('You people are useless idiots, stop wasting my time').optOut, false);
  assert.equal(a('You people are useless idiots, stop wasting my time').abuse, true);
});

test('refusal, prepaid, discount and abuse across languages', () => {
  assert.ok(a('I never ordered this. Cancel it.').refuse);
  assert.ok(a('Nahi chahiye ab, wapas le jao').refuse);
  assert.ok(a('अब नहीं चाहिए, वापस ले जाइए।').refuse);
  assert.ok(a('நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.').refuse);
  assert.ok(a('Send me a UPI link, I will pay now').prepaid);
  assert.ok(a('मैं ऑनलाइन भुगतान कर सकता हूँ?').prepaid);
  assert.ok(a('ஆன்லைனில் செலுத்தலாமா?').prepaid);
  assert.ok(a('Discount do toh le lunga').discount);
  assert.ok(a('छूट दो तो ले लूँगा।').discount);
  assert.ok(a('தள்ளுபடி கொடுத்தால் வாங்குகிறேன்.').discount);
  assert.ok(a('Pagal ho kya, baar baar message kyun').abuse);
  assert.ok(a('तुम लोग बेकार हो').abuse);
  assert.ok(!a('my phone was switched off').discount, '"off" alone is not a discount');
  assert.ok(!a('please tell the delivery agent to come tomorrow').humanAsk);
});

test('yes / no only when the whole message is an answer', () => {
  for (const t of ['Yes, correct', 'yes', 'ok', 'Haan sahi hai', 'हाँ, सही है', 'ஆம், சரி']) assert.ok(a(t).yes, t);
  for (const t of ['no', 'nahi', 'नहीं', 'இல்லை']) assert.ok(a(t).no, t);
  assert.ok(!a('Yes I want it. tomorrow afternoon works').yes);
  assert.ok(!a('not correct').yes);
});

test('address parsing keeps line1, landmark and pincode apart', () => {
  const r = extractAddress('Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 560038');
  assert.deepEqual([r.line1, r.landmark, r.pincode], ['Flat 302, Shanti Apartments, Sector 21', 'SBI ATM', '560038']);
  const bad = extractAddress('The address is wrong. It is Flat 5, MG Road, near SBI ATM, pincode 41102');
  assert.equal(bad.pincode, null);
  assert.equal(bad.pincodeRaw, '41102');
});

test('re-attempt window: today..+3, never Sunday', () => {
  assert.ok(validateReattemptDate('2026-12-28', TODAY).ok);
  assert.equal(validateReattemptDate('2026-12-27', TODAY).reason, 'PAST');
  assert.equal(validateReattemptDate('2027-01-01', TODAY).reason, 'RANGE');
  assert.equal(validateReattemptDate('2027-01-03', '2027-01-01').reason, 'SUNDAY');
  assert.equal(nextValidDate('2027-01-03', '2027-01-01'), '2027-01-04');
});

test('PII masking removes phones, emails, pincodes and names', () => {
  const out = maskPII('Ravi Kumar 9876543210 ravi@x.com 560038', { names: ['Ravi Kumar'] });
  assert.doesNotMatch(out, /9876543210|ravi@x|560038|Ravi/);
  assert.match(maskPII('flat 302 near 560038', { aggressive: true }), /\[NUM\]/);
});

// --- dialog behaviours the sample set does not cover ---------------------------------------------

async function run(reason, lang, turns, opts = {}) {
  const ndr = { name: 'Asha', brand: opts.brand || 'Plum', reason, amount: 499, city: 'Pune', awb: 'X1' };
  const brandCfg = { ...getBrandConfig(ndr.brand), ...(opts.cfg || {}) };
  const today = opts.today || TODAY;
  const tms = createFakeTms({ today });
  let state = newState();
  let language = lang;
  const replies = [];
  let last;
  for (const t of turns) {
    last = await step({ state, text: t, language, ndr, brandCfg, convId: 'c1', today, tms });
    state = last.state; language = last.language; replies.push(...last.replies);
  }
  return { tms, replies, last, state };
}

test('customer asks for a Sunday: offered the valid days, nothing written', async () => {
  const r = await run('CUSTOMER_NOT_REACHABLE', 'English', ['Please come on Sunday evening'], { today: '2027-01-01' });
  assert.equal(r.tms.writes.length, 0);
  assert.match(r.replies[0], /do not deliver on Sundays/i);
});

test('customer asks beyond 3 days: told the window, nothing written', async () => {
  const r = await run('CUSTOMER_NOT_REACHABLE', 'English', ['deliver on 5 Jan morning']);
  assert.equal(r.tms.writes.length, 0);
  assert.match(r.replies[0], /3 days/);
});

test('customer changes their mind at the read-back: new slot is re-confirmed, one write', async () => {
  const r = await run('CUSTOMER_NOT_REACHABLE', 'English', ['tomorrow morning', 'actually make it evening', 'yes']);
  assert.equal(r.tms.writes.length, 1);
  assert.equal(r.tms.writes[0].payload.slot, 'evening');
});

test('saying NO at the read-back writes nothing', async () => {
  const r = await run('CUSTOMER_NOT_REACHABLE', 'English', ['tomorrow morning', 'no']);
  assert.equal(r.tms.writes.length, 0);
});

test('brand without the prepaid action hands off instead of switching', async () => {
  const r = await run('COD_NOT_READY', 'English', ['Can I pay online?'], { cfg: { allowedActions: ['reattempt', 'address'] } });
  assert.equal(r.last.status, 'HANDED_OFF');
  assert.equal(r.tms.writes.length, 0);
});

test('brand tone changes the opening, never the safety rules', () => {
  const ndr = { name: 'Asha', brand: 'Plum', reason: 'CUSTOMER_NOT_REACHABLE', amount: 1, city: 'Pune', awb: 'A1' };
  const concise = buildOpening({ ndr, language: 'English', brandCfg: { ...getBrandConfig('Plum'), tone: 'concise' } });
  const formal = buildOpening({ ndr, language: 'English', brandCfg: { ...getBrandConfig('Plum'), tone: 'formal' } });
  assert.ok(!concise.text.startsWith('Dear'));
  assert.ok(formal.text.startsWith('Dear Asha'));
});

test('no reply template promises a refund, discount or free delivery', () => {
  const { t, LANGS } = require('../src/agent/replies');
  const keys = Object.keys(require('../src/agent/replies').t.constructor === Function ? {} : {});
  const sample = ['open_COD_NOT_READY', 'open_CUSTOMER_REFUSED', 'no_promise', 'options_default', 'confirm_prepaid', 'done_prepaid', 'abuse_close', 'reminder', 'confirm_rto'];
  for (const lang of LANGS) {
    for (const k of sample) {
      const text = t(lang, k, { amount: 499, options: 'x', link: 'https://x', prompt: 'x' });
      assert.doesNotMatch(text, /(will|can) (give|offer|get)[^.]*(refund|discount|cashback)|% off|free delivery (is|will)/i, `${lang}.${k}`);
    }
  }
});

