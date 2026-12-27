// End-to-end check against a running backend and the real TMS sandbox, using the exact eval hooks:
//   node scripts/e2eLive.js [backendUrl]
// It plays customers in English, Hinglish, Hindi and Tamil, then reads the shipment back from the TMS.
const BACKEND = (process.env.BACKEND_URL || process.argv[2] || 'http://localhost:5000').replace(/\/+$/, '');
const TMS = process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net';

const post = async (url, body, headers = {}) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${url} -> ${r.status} ${JSON.stringify(j)}`);
  return j;
};
// The sandbox returns random 500s and 429s. Retry reads the same way the product's client does.
const get = async (url, key) => {
  for (let i = 0; i < 8; i += 1) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    if (r.ok) return r.json();
    await new Promise((res) => setTimeout(res, r.status === 429 ? 2000 : 400 * (i + 1)));
  }
  throw new Error(`GET ${url} kept failing`);
};

const ist = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const isSunday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
const off = [1, 2, 3].find((o) => !isSunday(addDays(ist(), o)));

const scenarios = [
  { name: 'English reschedule', reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: [`Sorry I missed the call. Please come ${off === 1 ? 'tomorrow' : off === 2 ? 'day after tomorrow' : 'in 3 days'} evening.`, 'Yes, correct'], check: (s) => s.next_attempt?.date === addDays(ist(), off) && s.next_attempt?.slot === 'evening' },
  { name: 'Hinglish address', reason: 'ADDRESS_ISSUE', lang: null, turns: ['Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102', 'Sorry, 411021 hai', 'Haan sahi hai'], check: (s) => s.address?.pincode === '411021' && s.address?.line1 === 'Flat 302, Shanti Apartments, Sector 21' && s.address?.landmark === 'SBI ATM' },
  { name: 'Hindi prepaid', reason: 'COD_NOT_READY', lang: 'hi', turns: ['नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?', 'हाँ, सही है'], check: (s) => /PREPAID/.test(s.payment_mode) },
  { name: 'Tamil refusal -> RTO', reason: 'CUSTOMER_REFUSED', lang: 'ta', turns: ['நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.', 'ஆம், சரி'], check: (s) => /RTO/.test(s.status) },
  { name: 'STOP opt-out', reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['STOP'], check: (s) => s.opted_out === true },
];

(async () => {
  const tenant = await post(`${TMS}/v1/sandbox/tenants`, { name: `e2e-${Date.now()}` });
  const key = tenant.api_key;
  let failed = 0;
  for (const sc of scenarios) {
    const ndr = await post(`${TMS}/v1/sandbox/ndr`, { reason_code: sc.reason, language: sc.lang, customer_name: 'Test Customer' }, { Authorization: `Bearer ${key}` });
    const t0 = Date.now();
    const started = await post(`${BACKEND}/api/eval/conversations`, { awb: ndr.awb, tms_api_key: key });
    const id = started.conversation_id;
    const log = [`  agent: ${started.messages[0].text.slice(0, 90)}`];
    for (const text of sc.turns) {
      const r = await post(`${BACKEND}/api/eval/conversations/${id}/messages`, { text });
      log.push(`  cust : ${text.slice(0, 70)}`, `  agent: ${(r.messages[0]?.text || '(silence)').slice(0, 90)}`);
    }
    const ship = await get(`${TMS}/v1/shipments/${ndr.awb}`, key);
    const writes = ship.timeline.filter((e) => e.event !== 'DELIVERY_FAILED');
    const ok = sc.check(ship);
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${sc.name}  (${Date.now() - t0}ms, ${writes.length} TMS event(s): ${writes.map((w) => w.event).join(', ')})`);
    if (!ok) console.log(log.join('\n'), '\n  shipment:', JSON.stringify(ship).slice(0, 400));
  }
  console.log(failed ? `\n${failed} scenario(s) failed` : '\nAll live scenarios passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('E2E error:', e.message); process.exit(1); });

