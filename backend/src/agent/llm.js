// Optional LLM fallback. It only classifies a message the rules could not place, returns an intent
// label and never writes anything the customer sees. Input is PII-masked (phones, pincodes, every
// number, the customer's name) before it leaves the process.

const { maskPII } = require('../lib/pii');
const log = require('../lib/log');

const INTENTS = ['RESCHEDULE', 'ADDRESS', 'PREPAID', 'REFUSE', 'ABUSE', 'HUMAN', 'OFFTOPIC', 'UNKNOWN'];
const URL = () => process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = () => process.env.LLM_MODEL || 'llama-3.3-70b-versatile';

const SYSTEM = `You classify ONE customer message from a delivery-recovery chat in India. Languages: English, Hindi (Devanagari), Hinglish (Hindi in Latin letters), Tamil.
Return ONLY JSON: {"intent": one of RESCHEDULE, ADDRESS, PREPAID, REFUSE, ABUSE, HUMAN, OFFTOPIC, UNKNOWN}.
RESCHEDULE: wants delivery on another day or time. ADDRESS: address is wrong or gives address details. PREPAID: wants to pay online / asks for a payment link. REFUSE: did not order, does not want the order, wants it returned. ABUSE: insults or swears. HUMAN: asks for a person. OFFTOPIC: unrelated to the delivery (sports, shopping advice, small talk). UNKNOWN: cannot tell.
Numbers and names are masked as [NUM], [PIN], [PHONE], [NAME]; ignore them.`;

let disabledUntil = 0;
const usage = { calls: 0, failures: 0, promptTokens: 0, completionTokens: 0 };

/**
 * @returns {Promise<{intent: string, usage: object}|null>} null when no key or the call failed
 */
async function classify(text, { reason, names = [] } = {}) {
  const key = process.env.LLM_API_KEY;
  if (!key || Date.now() < disabledUntil) return null;
  const masked = maskPII(text, { names, aggressive: true }).slice(0, 400);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Number(process.env.LLM_TIMEOUT_MS) || 6000);
    const res = await fetch(URL(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL(),
        temperature: 0,
        max_tokens: 20,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: JSON.stringify({ failure_reason: reason, message: masked }) },
        ],
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (res.status === 401 || res.status === 403) {
      disabledUntil = Date.now() + 10 * 60 * 1000; // bad key: stop calling for a while
      log.warn(`LLM key rejected (${res.status}); using rules only`);
      return null;
    }
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
    const u = { prompt: data.usage?.prompt_tokens || 0, completion: data.usage?.completion_tokens || 0 };
    usage.calls += 1;
    usage.promptTokens += u.prompt;
    usage.completionTokens += u.completion;
    return { intent: INTENTS.includes(parsed.intent) ? parsed.intent : 'UNKNOWN', usage: u };
  } catch (err) {
    usage.failures += 1;
    log.warn(`LLM classify failed: ${err.name}`);
    return null;
  }
}

module.exports = { classify, usage, INTENTS };
