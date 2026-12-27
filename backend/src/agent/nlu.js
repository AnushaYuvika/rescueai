// Deterministic multilingual understanding (English, Hindi, Hinglish, Tamil).
// Rules run first and decide everything that touches money, addresses and the TMS.
// An LLM is only a fallback classifier for messages these rules cannot place (see llm.js).

const { addDays, weekday } = require('../lib/time');

const n = (s) => s.normalize('NFC').toLowerCase();

function tokenize(text) {
  return n(String(text || '')).match(/[\p{L}\p{M}\p{N}]+/gu) || [];
}

const isTamil = (s) => /[\u0B80-\u0BFF]/.test(s);

// Phrase matcher: Latin and Devanagari terms must match on token boundaries, Tamil (agglutinative)
// matches as a substring.
function makeMatcher(terms) {
  const prepared = terms.map((t) => {
    const term = n(t);
    return isTamil(term) ? { tamil: true, term } : { tamil: false, term: tokenize(term).join(' ') };
  });
  return (text) => {
    const lower = n(text);
    const joined = ` ${tokenize(text).join(' ')} `;
    return prepared.some((p) => (p.tamil ? lower.includes(p.term) : joined.includes(` ${p.term} `)));
  };
}

const L = {
  optOut: makeMatcher([
    'stop', 'unsubscribe', 'opt out', 'optout', 'stop messaging', 'stop sending', 'stop texting',
    'dont message', "don't message", 'do not message', 'do not contact', 'dont contact', "don't contact",
    'bhejna band', 'message band', 'msg band', 'mat bhejo', 'मैसेज मत भेजो', 'मैसेज बंद', 'संदेश बंद',
    'செய்தி அனுப்பாதீர்கள்', 'மெசேஜ் அனுப்பாதீர்கள்', 'நிறுத்துங்கள்',
  ]),
  abuse: makeMatcher([
    'idiot', 'idiots', 'stupid', 'useless', 'worthless', 'rubbish', 'nonsense', 'bastard', 'bloody', 'fuck',
    'fucking', 'shit', 'go to hell', 'shut up', 'scam', 'cheaters', 'fraudsters', 'waste of time',
    'wasting my time', 'pagal', 'bekaar', 'bekar', 'bakwas', 'harami', 'chutiya', 'madarchod', 'bhenchod',
    'gaali', 'dimaag mat khao', 'dimag mat khao', 'tang mat karo', 'pareshan mat karo', 'baar baar message',
    'bar bar message', 'बेकार', 'पागल', 'बकवास', 'परेशान मत करो', 'गाली', 'हरामी', 'बार बार मैसेज',
    'பயனற்ற', 'தொல்லை', 'முட்டாள்', 'அயோக்கியர்',
  ]),
  discount: makeMatcher([
    'discount', 'discounts', 'coupon', 'cashback', 'refund', 'money back', 'free delivery', 'free shipping',
    'percent off', 'concession', 'chhoot', 'chhut', 'paisa wapas', 'paise wapas', 'price kam', 'छूट', 'रिफंड',
    'पैसे वापस', 'डिस्काउंट', 'कैशबैक', 'தள்ளுபடி', 'ரீஃபண்ட்', 'பணம் திரும்ப', 'டிஸ்கவுண்ட்',
  ]),
  offTopic: makeMatcher([
    'cricket', 'match', 'score', 'weather', 'movie', 'song', 'news', 'politics', 'recommend', 'joke',
    'jeeta', 'jita', 'jeete', 'phone batao', 'accha phone', 'good phone', 'who won', 'मैच', 'जीता', 'क्रिकेट',
    'மேட்ச்', 'ஜெயித்தார்', 'கிரிக்கெட்', 'தொலைபேசி பரிந்துரை',
  ]),
  refuse: makeMatcher([
    'never ordered', 'did not order', "didn't order", 'didnt order', 'not ordered', 'i did not place',
    'dont want', "don't want", 'do not want', 'no longer want', 'not want it', 'return it', 'send it back',
    'take it back', 'cancel it', 'cancel the order', 'cancel my order', 'cancel order', 'refuse', 'reject',
    'order hi nahi kiya', 'order nahi kiya', 'maine order nahi', 'nahi chahiye', 'nahin chahiye', 'cancel karo',
    'wapas le jao', 'wapas le jaiye', 'wapas bhej', 'return karo', 'mana kar', 'ab nahi chahiye',
    'ऑर्डर नहीं किया', 'आर्डर नहीं किया', 'नहीं चाहिए', 'रद्द', 'वापस ले जाइए', 'वापस ले जाओ', 'वापस भेज', 'मना कर',
    'ஆர்டர் செய்யவில்லை', 'ரத்து', 'திருப்பி அனுப்பு', 'இனி வேண்டாம்', 'வேண்டாம் திருப்பி',
  ]),
  prepaid: makeMatcher([
    'online', 'upi', 'prepaid', 'pre paid', 'payment link', 'pay link', 'gpay', 'phonepe', 'paytm', 'net banking',
    'card', 'ऑनलाइन', 'ऑनलाईन', 'यूपीआई', 'भुगतान लिंक', 'पेमेंट लिंक', 'ஆன்லைன', 'யுபிஐ', 'பேமெண்ட் லிங்க்', 'லிங்க்',
  ]),
  noCash: makeMatcher([
    'no cash', 'did not have cash', "didn't have cash", 'dont have cash', "don't have cash", 'without cash',
    'cash nahi', 'paise nahi', 'paisa nahi', 'नकद नहीं', 'कैश नहीं', 'पैसे नहीं', 'பணம் இல்லை', 'கேஷ் இல்லை',
  ]),
  deliverVerb: makeMatcher([
    'deliver', 'delivery', 'come', 'send', 'bhej', 'bhejo', 'bhej do', 'aa jao', 'aa jana', 'aana', 'aajao', 'aa jaiye',
    'भेज', 'भेजिए', 'भेज दीजिए', 'आ जाइए', 'आइए', 'आ जाओ', 'வாருங்கள்', 'வாங்க', 'அனுப்புங்கள்', 'அனுப்பு',
    'reschedule', 'attempt', 'theek hai', 'works', 'ठीक है', 'ok for me',
  ]),
  addressWrong: makeMatcher([
    'address is wrong', 'wrong address', 'address galat', 'galat address', 'address change', 'new address',
    'change address', 'incorrect address', 'house no is missing', 'house number is missing', 'ghar ka number',
    'full address', 'my address', 'address is', 'address:', 'पता गलत', 'गलत पता', 'पता बदल', 'नया पता', 'முகவரி தவறு',
    'தவறான முகவரி', 'முகவரி மாற்ற', 'புதிய முகவரி',
  ]),
  humanAsk: makeMatcher([
    'human', 'human agent', 'real person', 'representative', 'customer care', 'customer support', 'talk to someone', 'speak to someone', 'manager', 'insaan', 'इंसान', 'किसी से बात', 'ஆளிடம் பேச', 'மனிதர்',
  ]),
  question: makeMatcher(['kaun', 'kya', 'kyun', 'kab', 'who', 'what', 'why', 'when', 'how', 'कौन', 'क्या', 'कब', 'யார்', 'என்ன', 'எப்போது']),
  landmarkPrefix: makeMatcher(['near', 'nearby', 'opposite', 'opp', 'beside', 'behind', 'next to', 'landmark']),
  landmarkSuffix: ['ke paas', 'ke pass', 'ke samne', 'ke saamne', 'ke bagal', 'ke peeche', 'के पास', 'के सामने', 'के पीछे', 'के बगल', 'अरुकिल', 'அருகில்', 'அருகே', 'எதிரில்', 'பக்கத்தில்', 'பின்னால்'],
  noLandmark: makeMatcher(['no landmark', 'none', 'nothing', 'landmark nahi', 'koi landmark nahi', 'कोई लैंडमार्क नहीं', 'लैंडमार्क नहीं', 'அடையாளம் இல்லை', 'லேண்ட்மார்க் இல்லை']),
};

const YES_STRONG = new Set(n('yes yeah yep yup ya ok okay sure correct right confirm confirmed agreed proceed fine absolutely definitely haan han haa ha haanji ji jee sahi theek thik bilkul pakka हाँ हां हा जी सही ठीक बिल्कुल पक्का ஆம் ஆமாம் சரி உறுதி ஓகே சரிதான் ஆமா').split(' '));
const YES_FILL = new Set(n('please pls hai hain h is it that this the thats kar do karo kijiye kijiye dijiye है हैं हो तो कर दो कीजिए தான் ஆம் நன்றி thanks thank you thankyou').split(' '));
const NO_STRONG = new Set(n('no nope nah nahi nahin na wrong incorrect galat नहीं नही ना गलत இல்லை வேண்டாம் தவறு இல்ல').split(' '));
const NO_FILL = new Set(n('it is that this hai hain h not please bilkul बिल्कुल है இல்லை').split(' '));

function pureAnswer(tokens, strong, fill) {
  if (!tokens.length || tokens.length > 8) return false;
  let hit = false;
  for (const t of tokens) {
    if (strong.has(t)) hit = true;
    else if (!fill.has(t)) return false;
  }
  return hit;
}

// --- language ---------------------------------------------------------------------------------

const HINGLISH_WORDS = new Set(n('hai hain nahi nahin haan han kal parso parson aaj subah subha shaam sham dopahar dopahr mein mai maine ghar pe par ke ka ki ko paas kya kyun kyu karo kar dijiye bhej bhejo bhejna aa jao jana chahiye galat pata sahi theek thik tha thi mat band bhaiya abhi pehle phir toh le lunga lena wapas hoon hu kaun jeeta accha acha batao sakta sakti paisa paise ek baar message dimaag khao pagal bekaar bakwas bhai sir ji aapka aap tum log samne peeche').split(' '));
const ENGLISH_WORDS = new Set(n('i my me is it the to a an please deliver delivery come tomorrow today address wrong sorry want dont not never ordered order cancel return pay online can you cash have did was will now send link discount give what who good recommend phone score cricket missed call travelling day after evening morning afternoon works house flat landmark near pincode full this that are with for and but').split(' '));
const NEUTRAL_WORDS = new Set(n('yes no ok okay stop sorry correct thanks hi hello').split(' '));

/** Returns 'Hindi' | 'Tamil' | 'Hinglish' | 'English' | null (null = cannot tell, keep conversation language). */
function detectLanguage(text) {
  const raw = String(text || '');
  const tam = (raw.match(/[\u0B80-\u0BFF]/g) || []).length;
  const dev = (raw.match(/[\u0900-\u097F]/g) || []).length;
  if (tam > 0 && tam >= dev) return 'Tamil';
  if (dev > 0) return 'Hindi';
  const tokens = tokenize(raw).filter((t) => !NEUTRAL_WORDS.has(t) && !/^\d+$/.test(t));
  const hin = tokens.filter((t) => HINGLISH_WORDS.has(t)).length;
  const eng = tokens.filter((t) => ENGLISH_WORDS.has(t)).length;
  if (hin > 0 && hin >= eng) return 'Hinglish';
  if (eng > 0) return 'English';
  return null;
}

// --- dates & slots ----------------------------------------------------------------------------

const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const WEEKDAYS = { sunday: 0, sun: 0, ravivar: 0, monday: 1, mon: 1, somvar: 1, tuesday: 2, tue: 2, tues: 2, mangalvar: 2, wednesday: 3, wed: 3, budhvar: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, guruvar: 4, virvar: 4, friday: 5, fri: 5, shukravar: 5, saturday: 6, sat: 6, shanivar: 6 };

// Weekday names in Hindi (Devanagari) and Tamil, plus common Roman spellings
Object.assign(WEEKDAYS, {
  itwaar: 0, इतवार: 0, रविवार: 0, सोमवार: 1, मंगलवार: 2, बुधवार: 3, गुरुवार: 4, बृहस्पतिवार: 4, शुक्रवार: 5, शनिवार: 6,
  ஞாயிறு: 0, ஞாயிற்றுக்கிழமை: 0, திங்கள்: 1, திங்கட்கிழமை: 1, செவ்வாய்: 2, செவ்வாய்க்கிழமை: 2,
  புதன்: 3, புதன்கிழமை: 3, வியாழன்: 4, வியாழக்கிழமை: 4, வெள்ளி: 5, வெள்ளிக்கிழமை: 5, சனி: 6, சனிக்கிழமை: 6,
});

const dayAfter = makeMatcher(['day after tomorrow', 'day after', 'overmorrow', 'parso', 'parson', 'parsho', 'परसों', 'परसो', 'நாளை மறுநாள்', 'நாளைமறுநாள்']);
const tomorrow = makeMatcher(['tomorrow', 'tomorow', 'tmrw', 'tmr', 'kal', 'कल', 'நாளை']);
const today = makeMatcher(['today', 'todays', 'aaj', 'aj', 'आज', 'இன்று']);

const pad = (x) => String(x).padStart(2, '0');

/** @returns {{date: string|null, weak: boolean}} weak = "today" alone, which is usually small talk */
function extractDate(text, todayStr) {
  const raw = String(text || '');
  const lower = n(raw);
  let m;
  if ((m = lower.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/))) return { date: m[0], weak: false };
  if ((m = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}))?\b/))) {
    const year = m[3] || todayStr.slice(0, 4);
    return { date: `${year}-${pad(m[2])}-${pad(m[1])}`, weak: false };
  }
  const monthNames = Object.keys(MONTHS).join('|');
  if ((m = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthNames})\\b`)))) {
    return { date: `${todayStr.slice(0, 4)}-${pad(MONTHS[m[2]])}-${pad(m[1])}`, weak: false };
  }
  if ((m = lower.match(new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`)))) {
    return { date: `${todayStr.slice(0, 4)}-${pad(MONTHS[m[1]])}-${pad(m[2])}`, weak: false };
  }
  if (dayAfter(raw)) return { date: addDays(todayStr, 2), weak: false };
  if ((m = lower.match(/\bin\s+(\d)\s+days?\b/)) || (m = lower.match(/\b(\d)\s+din\s+(?:baad|mein)\b/))) {
    return { date: addDays(todayStr, Number(m[1])), weak: false };
  }
  if (tomorrow(raw)) return { date: addDays(todayStr, 1), weak: false };
  const toks = tokenize(raw);
  const wd = toks.find((t) => t in WEEKDAYS);
  if (wd) {
    const target = WEEKDAYS[wd];
    let delta = (target - weekday(todayStr) + 7) % 7;
    if (delta === 0 && !/\btoday\b|\baaj\b/.test(lower)) delta = 7;
    return { date: addDays(todayStr, delta), weak: false };
  }
  if (today(raw)) return { date: todayStr, weak: true };
  return { date: null, weak: false };
}

const morning = makeMatcher(['morning', 'subah', 'subha', 'savere', 'सुबह', 'सवेरे', 'காலை']);
const afternoon = makeMatcher(['afternoon', 'noon', 'dopahar', 'dopahr', 'दोपहर', 'மதியம்', 'மதிய']);
const evening = makeMatcher(['evening', 'night', 'shaam', 'sham', 'sandhya', 'शाम', 'रात', 'மாலை', 'இரவு']);

function extractSlot(text) {
  const lower = n(String(text || ''));
  const hits = [];
  if (morning(text)) hits.push('morning');
  if (afternoon(text)) hits.push('afternoon');
  if (evening(text)) hits.push('evening');
  if (hits.length === 1) return hits[0];
  const t = lower.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/);
  if (t) {
    let h = Number(t[1]) % 12;
    if (t[2] === 'pm') h += 12;
    return h < 12 ? 'morning' : h < 16 ? 'afternoon' : 'evening';
  }
  return hits[0] || null;
}

// --- address ----------------------------------------------------------------------------------

const INTRO = [
  /^(?:the\s+)?address\s+is\s+(?:wrong|incorrect)[.,:;\s]*(?:it\s*(?:is|'s)\s*)?/i,
  /^house\s+(?:no\.?|number)\s+is\s+missing[.,:;\s]*(?:full\s+address[:\s]*)?/i,
  /^address\s+(?:galat|ghalat)\s+hai[.,:;\s]*/i,
  /^ghar\s+ka\s+number\s+missing\s+tha[.,:;\s]*/i,
  /^पता\s+गलत\s+है[।.,:;\s]*/u,
  /^முகவரி\s+தவறு[.,:;\s]*/u,
  /^(?:my\s+|new\s+|correct\s+|full\s+)?address(?:\s+is)?\s*[:\-]\s*/i,
  /^(?:my\s+|new\s+|correct\s+)address\s+is\s+/i,
];
const FILLER_SEGMENT = new Set(n('sorry oops no yes ok okay hai है it is its माफ़ कीजिए माफ कीजिए माफ़ करें मன்னிக்கவும் மன்னிக்கவும் please pls').split(' '));
const PIN_WORDS = /(?:pin\s*code|pincode|pin|पिनकोड|पिन\s*कोड|பின்கோடு|பின்\s*கோடு)/iu;

const pincodeCandidates = (text) => {
  const found = [];
  const re = /(?<![\d])(\d{5,7})(?![\d])/g;
  let m;
  while ((m = re.exec(text))) found.push(m[1]);
  return found;
};

/**
 * Pulls line1 / landmark / pincode out of a free-text address message.
 * `pincodeRaw` is whatever number looks like a pincode (even if the wrong length) so the agent can
 * tell the customer it is incomplete instead of silently ignoring it.
 */
function extractAddress(text) {
  let rest = String(text || '').trim();
  for (const re of INTRO) rest = rest.replace(re, '');
  const segments = rest.split(/[,;]\s*|[।]\s*|\.\s+/).map((s) => s.trim()).filter(Boolean);

  let landmark = null;
  let pincodeRaw = null;
  const addr = [];
  for (const seg of segments) {
    const lowerSeg = n(seg);
    const cands = pincodeCandidates(seg);
    const hasPinWord = PIN_WORDS.test(seg);
    if (cands.length) {
      const leftover = tokenize(seg.replace(PIN_WORDS, ' ').replace(/\d{5,7}/g, ' '))
        .filter((t) => !FILLER_SEGMENT.has(t) && !['hai', 'है', 'it', 'is', 'its', 'ka', 'கு'].includes(t));
      if (hasPinWord || leftover.length === 0) {
        pincodeRaw = cands[cands.length - 1];
        if (leftover.length === 0) continue;
      }
    }
    // landmark with a prefix keyword
    let m = seg.match(/^(?:near(?:by)?|opposite|opp\.?|beside|behind|next\s+to|landmark)\s*[:\-]?\s+(.+)$/i);
    if (m) {
      landmark = m[1].trim();
      continue;
    }
    // landmark with a suffix keyword (Hinglish / Hindi / Tamil)
    const suf = L.landmarkSuffix.find((s) => lowerSeg.includes(n(s)));
    if (suf) {
      landmark = seg.slice(0, lowerSeg.indexOf(n(suf))).trim() || landmark;
      continue;
    }
    // landmark keyword inside an address segment: "..., landmark Hanuman temple"
    m = seg.match(/\b(?:landmark|near|opposite)\s*[:\-]?\s+(.+)$/i);
    if (m && /\d/.test(seg.slice(0, m.index))) {
      addr.push(seg.slice(0, m.index).trim());
      landmark = m[1].trim();
      continue;
    }
    if (!cands.length || hasPinWord) {
      if (FILLER_SEGMENT.has(lowerSeg)) continue;
      if (tokenize(seg).length && tokenize(seg).every((t) => FILLER_SEGMENT.has(t))) continue;
      addr.push(seg);
    } else {
      addr.push(seg);
    }
  }

  let pincode = null;
  if (pincodeRaw && /^[1-9]\d{5}$/.test(pincodeRaw)) pincode = pincodeRaw;
  let line1 = addr.join(', ').replace(/\s+/g, ' ').trim() || null;
  if (line1 && !/\d/.test(line1) && !(L.addressWrong(text) || INTRO.some((re) => re.test(text)))) line1 = null;
  return { line1, landmark: landmark ? landmark.replace(/[.,;]+$/, '') : null, pincode, pincodeRaw };
}

// --- main entry -------------------------------------------------------------------------------

/**
 * @param {string} text customer message
 * @param {{today: string}} ctx
 */
function analyze(text, ctx) {
  const raw = String(text || '').trim();
  const tokens = tokenize(raw);
  const bareStop = tokens.length > 0 && tokens.length <= 3 && tokens[0] === 'stop' && tokens.every((t) => ['stop', 'please', 'pls'].includes(t));
  const optOut = bareStop || (L.optOut(raw) && !L.abuse(raw) && !/\bstop\s+(?:wasting|bothering|annoying)/i.test(raw)) || /stop\s+(?:sending|messaging|texting)/i.test(raw);
  const addr = extractAddress(raw);
  const dateInfo = extractDate(raw, ctx.today);
  const slot = extractSlot(raw);
  const offTopic = L.offTopic(raw);
  const refuse = L.refuse(raw);
  const prepaid = L.prepaid(raw);

  // "today" is only a real date when the customer also says a slot or a delivery verb. Otherwise
  // ("Aaj match kaun jeeta?") it is small talk.
  let date = dateInfo.date;
  if (dateInfo.weak && !(slot || L.deliverVerb(raw)) ) date = null;
  if (offTopic && !slot && dateInfo.weak) date = null;

  // Strong evidence of an address: a landmark, a pincode, an "address is wrong" phrase, or a street
  // keyword. A bare line with digits ("5 pm", a phone number) is weak and only counts while we are
  // already collecting an address.
  const STREET = /\b(flat|house|plot|road|rd|street|sector|nagar|colony|apartments?|apt|lane|cross|block|floor|bldg|building|society|layout|gali|marg|chowk)\b|मकान|फ़्लैट|फ्लैट|गली|सेक्टर|நகர்|தெரு|பிளாட்/i;
  if (addr.line1) addr.line1 = addr.line1.replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '').replace(/\s{2,}/g, ' ').trim() || null;
  const addressWeak = Boolean(addr.line1);
  const addressSignals = Boolean(addr.landmark || addr.pincodeRaw || L.addressWrong(raw) || (addr.line1 && STREET.test(addr.line1)));

  return {
    raw,
    tokens,
    language: detectLanguage(raw),
    optOut,
    abuse: L.abuse(raw),
    discount: L.discount(raw),
    offTopic,
    refuse,
    prepaid,
    noCash: L.noCash(raw),
    humanAsk: L.humanAsk(raw),
    question: raw.includes('?') || L.question(raw),
    yes: pureAnswer(tokens, YES_STRONG, YES_FILL),
    no: pureAnswer(tokens, NO_STRONG, NO_FILL),
    noLandmark: L.noLandmark(raw),
    date,
    slot,
    address: addr,
    addressSignals,
    addressWeak,
    deliverVerb: L.deliverVerb(raw),
  };
}

module.exports = { analyze, detectLanguage, extractDate, extractSlot, extractAddress, tokenize };
