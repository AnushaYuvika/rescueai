// Generates the landing page's sample conversations by running the REAL dialog engine against the
// fake TMS, so what visitors see is what the product does. Output is committed:
//   frontend/src/landing/samples.json
// Re-run after changing any reply template:  node scripts/genSamples.js

const fs = require('fs');
const path = require('path');
const { step, newState, buildOpening } = require('../src/agent/dialog');
const { getBrandConfig } = require('../src/agent/brands');
const { createFakeTms } = require('../src/eval/fakeTms');

const YES = { English: 'Yes, correct', Hinglish: 'Haan sahi hai', Hindi: 'हाँ, सही है', Tamil: 'ஆம், சரி' };

const SCENARIOS = [
  {
    id: 'CUSTOMER_NOT_REACHABLE', title: 'Customer unavailable', blurb: 'The courier could not reach the customer.', today: '2026-12-28', amount: 499,
    turns: {
      English: ['Sorry I missed the call. Please come tomorrow evening.', 'YES'],
      Hinglish: ['Sorry phone band tha. kal shaam ko bhej do', 'YES'],
      Hindi: ['माफ़ कीजिए, फ़ोन बंद था। कल शाम को भेज दीजिए।', 'YES'],
      Tamil: ['மன்னிக்கவும், போன் எடுக்கவில்லை. நாளை மாலை அனுப்புங்கள்.', 'YES'],
    },
  },
  {
    id: 'ADDRESS_ISSUE', title: 'Incorrect address', blurb: 'The address was wrong or incomplete.', today: '2026-12-28', amount: 499,
    turns: {
      English: ['The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 41102', 'Sorry, it is 411021', 'YES'],
      Hinglish: ['Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102', 'Sorry, 411021 hai', 'YES'],
      Hindi: ['पता गलत है। Flat 302, Shanti Apartments, Sector 21, SBI ATM के पास, पिनकोड 41102', 'माफ़ कीजिए, 411021 है', 'YES'],
      Tamil: ['முகவரி தவறு. Flat 302, Shanti Apartments, Sector 21, SBI ATM அருகில், பின்கோடு 41102', 'மன்னிக்கவும், 411021', 'YES'],
    },
  },
  {
    id: 'COD_NOT_READY', title: 'Cash on delivery issue', blurb: 'The customer had no cash at the door.', today: '2026-12-28', amount: 499,
    turns: {
      English: ['I did not have cash. Can I pay online instead?', 'YES'],
      Hinglish: ['Cash nahi tha. Online pay kar sakta hoon kya?', 'YES'],
      Hindi: ['नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?', 'YES'],
      Tamil: ['பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?', 'YES'],
    },
  },
  {
    id: 'FUTURE_DELIVERY_REQUESTED', title: 'Rescheduling', blurb: 'The customer wants another day. Sunday is not available.', today: '2027-01-01', amount: 499,
    turns: {
      English: ['Please come on Sunday morning', 'Monday morning then', 'YES'],
      Hinglish: ['Sunday subah bhej do', 'Monday subah theek hai', 'YES'],
      Hindi: ['रविवार सुबह भेज दीजिए', 'सोमवार सुबह ठीक है', 'YES'],
      Tamil: ['ஞாயிறு காலை வாருங்கள்', 'திங்கள் காலை சரி', 'YES'],
    },
  },
  {
    id: 'CUSTOMER_REFUSED', title: 'Customer refusal', blurb: 'The customer says they never ordered it.', today: '2026-12-28', amount: 499,
    turns: {
      English: ['I never ordered this. Cancel it.', 'YES'],
      Hinglish: ['Maine order hi nahi kiya. Cancel karo', 'YES'],
      Hindi: ['मैंने यह ऑर्डर नहीं किया। रद्द कीजिए।', 'YES'],
      Tamil: ['நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.', 'YES'],
    },
  },
];

const LABEL = {
  reattempt: 'Reattempt requested',
  address: 'Address updated',
  prepaid: 'Payment requested',
  rto: 'Return requested',
};
const ENDPOINT = {
  reattempt: 'POST /v1/shipments/{awb}/reattempt',
  address: 'POST /v1/shipments/{awb}/address',
  prepaid: 'POST /v1/shipments/{awb}/payment-mode',
  rto: 'POST /v1/shipments/{awb}/rto',
};

async function play(sc, language) {
  const ndr = { name: 'Asha', brand: 'Sample Store', reason: sc.id, amount: sc.amount, city: 'Bengaluru', awb: 'SAMPLE-1042' };
  const brandCfg = getBrandConfig('Sample Store');
  const tms = createFakeTms({ today: sc.today });
  const opening = buildOpening({ ndr, language, brandCfg });
  const messages = [{ from: 'agent', text: opening.text }];
  let state = newState();
  let lang = opening.language;
  for (const raw of sc.turns[language]) {
    const text = raw === 'YES' ? YES[language] : raw;
    messages.push({ from: 'customer', text });
    const res = await step({ state, text, language: lang, ndr, brandCfg, convId: 'sample', today: sc.today, tms });
    state = res.state;
    lang = res.language;
    res.replies.forEach((r) => messages.push({ from: 'agent', text: r }));
  }
  const w = tms.writes[0];
  if (!w) throw new Error(`Sample ${sc.id}/${language} produced no TMS write. Fix the script, not the output.`);
  return {
    messages,
    tms: { endpoint: ENDPOINT[w.kind], body: w.payload, outcome: LABEL[w.kind], kind: w.kind },
  };
}

(async () => {
  const out = { generatedFrom: 'backend/scripts/genSamples.js (real dialog engine, fake TMS)', scenarios: [] };
  for (const sc of SCENARIOS) {
    const languages = {};
    for (const lang of Object.keys(sc.turns)) languages[lang] = await play(sc, lang);
    out.scenarios.push({ id: sc.id, title: sc.title, blurb: sc.blurb, languages });
  }
  const file = path.join(__dirname, '../../frontend/src/landing/samples.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  const lines = out.scenarios.map((s) => `${s.title}: ${Object.values(s.languages).map((l) => l.messages.length).join('/')} messages, ${s.languages.English.tms.outcome}`);
  console.log(`Wrote ${file}\n${lines.join('\n')}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
