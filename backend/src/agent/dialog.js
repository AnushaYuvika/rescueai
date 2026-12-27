// Conversation state machine. Pure of I/O: the TMS and the optional LLM classifier are injected, so
// the same code runs live, in tests and in the offline eval harness.
//
// Flow for every action: collect -> read back -> customer says YES -> TMS write -> confirm result.
// Nothing is written to the TMS before the customer confirms.

const { analyze } = require('./nlu');
const { t, greeting, fmtDate, fmtSlot } = require('./replies');
const { validateReattemptDate, validWindow } = require('../lib/time');
const { sha256 } = require('../lib/crypto');

const REASON_KEY = {
  CUSTOMER_NOT_REACHABLE: 'CUSTOMER_NOT_REACHABLE',
  FUTURE_DELIVERY_REQUESTED: 'FUTURE_DELIVERY_REQUESTED',
  ADDRESS_ISSUE: 'ADDRESS_ISSUE',
  COD_NOT_READY: 'COD_NOT_READY',
  CUSTOMER_REFUSED: 'CUSTOMER_REFUSED',
};
const PROMPT_KEY = {
  CUSTOMER_NOT_REACHABLE: 'prompt_NOT_REACHABLE',
  FUTURE_DELIVERY_REQUESTED: 'prompt_NOT_REACHABLE',
  ADDRESS_ISSUE: 'prompt_ADDRESS',
  COD_NOT_READY: 'prompt_COD',
  CUSTOMER_REFUSED: 'prompt_REFUSED',
};
const ACTION_FOR_GOAL = { RESCHEDULE: 'reattempt', ADDRESS: 'address', PREPAID: 'prepaid', RTO: 'rto' };
const MAX_UNCLEAR = 3;

function newState() {
  return { stage: 'OPEN', goal: null, awaiting: null, slots: {}, unclear: 0 };
}

function normalizeLanguage(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'hi' || v === 'hindi') return 'Hindi';
  if (v === 'ta' || v === 'tamil') return 'Tamil';
  if (v === 'hinglish') return 'Hinglish';
  if (v === 'en' || v === 'english') return 'English';
  return 'English';
}

/** First message of a conversation, specific to the failure reason, in the customer's language. */
function buildOpening({ ndr, language, brandCfg }) {
  const lang = brandCfg.languages.includes(language) ? language : brandCfg.languages[0] || 'English';
  const key = `open_${REASON_KEY[ndr.reason] || 'generic'}`;
  // Greeting on its own line, so the sentence after the comma does not start with a capital mid-line.
  const body = [
    t(lang, 'intro', { brand: ndr.brand || 'your', awb: ndr.awb }),
    t(lang, key.replace('open_undefined', 'open_generic'), { amount: ndr.amount }),
  ].join(' ');
  return { text: [greeting(lang, brandCfg.tone, ndr.name), body].filter(Boolean).join('\n'), language: lang };
}

const promptFor = (lang, reason) => t(lang, PROMPT_KEY[reason] || 'ask_date_slot');

const done = (r) => r;

/**
 * @param {object} ctx
 * @param {object} ctx.state          conversation state (see newState)
 * @param {string} ctx.text           customer message
 * @param {string} ctx.language       current conversation language
 * @param {object} ctx.ndr            {name, brand, reason, amount, city, awb}
 * @param {object} ctx.brandCfg
 * @param {string} ctx.convId
 * @param {string} ctx.today          IST date YYYY-MM-DD
 * @param {object} ctx.tms            {checkPincode(pin), write(kind, payload, key)}
 * @param {Function} [ctx.classify]   optional LLM fallback: (text) => Promise<{intent}|null>
 */
async function step(ctx) {
  const state = JSON.parse(JSON.stringify(ctx.state || newState()));
  state.slots = state.slots || {};
  const { ndr, brandCfg, tms, today } = ctx;
  const sig = analyze(ctx.text, { today });
  let lang = sig.language && brandCfg.languages.includes(sig.language) ? sig.language : ctx.language;
  const events = [];
  const out = (replies, extra = {}) => ({ replies: [].concat(replies), state, language: lang, events, ...extra });
  const say = (key, p) => t(lang, key, p);
  const prompt = () => promptFor(lang, ndr.reason);

  const handoff = (key = 'handoff', reason = 'CUSTOMER_REQUEST') => {
    events.push({ type: 'HANDOFF', detail: reason });
    return out(say(key), { status: 'HANDED_OFF', handoffReason: reason });
  };

  // ---- 1. Hard stops: STOP, abuse, human request ----------------------------------------------
  if (sig.optOut) {
    try {
      await tms.write('optout', {}, `${ctx.convId}:optout`);
    } catch (err) {
      events.push({ type: 'TMS_OPTOUT_PENDING', detail: String(err.code || err.message) });
    }
    return out(say('opt_out_done'), { status: 'OPTED_OUT', outcome: 'OPTED_OUT' });
  }
  if (sig.abuse) {
    events.push({ type: 'CLOSED_ABUSE', detail: 'Customer was abusive; closed politely' });
    return out(say('abuse_close'), { status: 'CLOSED', outcome: 'CLOSED_ABUSE' });
  }
  if (sig.humanAsk) return handoff();

  // ---- 2. Pending confirmation ----------------------------------------------------------------
  let goal = state.goal;
  if (state.stage === 'CONFIRMING') {
    const changed = absorb(goal, sig, state, ctx);
    if (!changed && sig.yes) return confirmAndWrite();
    if (!changed && sig.no) {
      if (goal === 'PREPAID' || goal === 'RTO') {
        Object.assign(state, { stage: 'OPEN', goal: null, awaiting: null });
        return out(say('changed_mind', { prompt: prompt() }));
      }
      state.stage = 'COLLECTING';
      return out(say('changed_mind', { prompt: say('ask_what_change') }));
    }
    if (!changed && sig.discount) return out([noPromise(), say('reconfirm')].join(' '));
    if (!changed && sig.refuse && goal !== 'RTO') goal = null; // fall through to goal detection
    else if (!changed && !(sig.date || sig.slot || sig.addressSignals || sig.prepaid)) {
      return out(say('reconfirm'));
    }
    if (changed) state.stage = 'COLLECTING';
  }

  // ---- 3. Negotiation (discount / refund) -----------------------------------------------------
  if (sig.discount && !(sig.date && sig.slot)) {
    state.unclear = 0;
    return out(noPromise());
  }

  // ---- 4. What does the customer want? --------------------------------------------------------
  let wanted = null;
  if (sig.refuse && !sig.prepaid && !sig.addressSignals) wanted = 'RTO';
  else if (sig.prepaid) wanted = 'PREPAID';
  else if (sig.addressSignals) wanted = 'ADDRESS';
  else if (sig.addressWeak && !sig.date && !sig.slot && (goal === 'ADDRESS' || ndr.reason === 'ADDRESS_ISSUE')) wanted = 'ADDRESS';
  else if (sig.date || sig.slot) wanted = 'RESCHEDULE';

  // Short answers to the question we just asked ("Hanuman temple", "no landmark").
  if (!wanted && state.stage === 'COLLECTING' && state.goal === 'ADDRESS') {
    if (state.awaiting === 'landmark' && sig.noLandmark) {
      state.slots.landmark = '';
      state.slots.landmarkSkipped = true;
      wanted = 'ADDRESS';
    } else if (state.awaiting === 'landmark' && sig.tokens.length <= 8 && !sig.yes && !sig.no) {
      state.slots.landmark = sig.raw.replace(/[.,;]+$/, '');
      wanted = 'ADDRESS';
    } else if (state.awaiting === 'line1' && /\d/.test(sig.raw)) {
      state.slots.line1 = sig.raw.replace(/[.,;]+$/, '');
      wanted = 'ADDRESS';
    }
  }
  // Slot filling continues only when the message carries something for the open goal. A message
  // with nothing usable (off-topic, gibberish) must not be mistaken for an answer.
  if (!wanted && goal && state.stage === 'COLLECTING' && (sig.yes || sig.no) === false && (sig.date || sig.slot || sig.addressSignals)) wanted = goal;

  // Bare YES/NO as the first reply: take the customer to the question for this failure reason.
  if (!wanted && (sig.yes || sig.no) && state.stage !== 'CONFIRMING') {
    state.unclear = 0;
    if (sig.yes) return startGoalFromReason();
    return out(say('clarify', { prompt: prompt() }));
  }

  // LLM fallback, only when the rules found nothing.
  if (!wanted && !sig.offTopic && ctx.classify) {
    const verdict = await ctx.classify(sig.raw, { reason: ndr.reason, names: ndr.names || [ndr.name] });
    if (verdict?.usage) events.push({ type: 'LLM_USAGE', detail: JSON.stringify(verdict.usage) });
    switch (verdict?.intent) {
      case 'RESCHEDULE': wanted = 'RESCHEDULE'; break;
      case 'ADDRESS': wanted = 'ADDRESS'; break;
      case 'PREPAID': wanted = 'PREPAID'; break;
      case 'REFUSE': wanted = 'RTO'; break;
      case 'ABUSE':
        events.push({ type: 'CLOSED_ABUSE', detail: 'Closed politely (classifier)' });
        return out(say('abuse_close'), { status: 'CLOSED', outcome: 'CLOSED_ABUSE' });
      case 'HUMAN': return handoff();
      case 'OFFTOPIC': return unclear(true);
      default: break;
    }
  }

  if (!wanted) return unclear(sig.offTopic);

  // ---- 5. Run the goal ------------------------------------------------------------------------
  state.unclear = 0;
  if (!brandCfg.allowedActions.includes(ACTION_FOR_GOAL[wanted])) return handoff('action_unavailable', 'ACTION_NOT_ALLOWED');
  if (state.goal !== wanted) {
    state.goal = wanted;
    state.stage = 'COLLECTING';
    if (wanted !== 'ADDRESS') state.slots = { ...(wanted === 'RESCHEDULE' ? pick(state.slots, ['date', 'slot']) : {}) };
    events.push({ type: 'INTENT', detail: wanted });
  }
  absorb(wanted, sig, state, ctx);
  return runGoal(wanted);

  // ===========================================================================================

  function pick(obj, keys) {
    return Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
  }

  function noPromise() {
    const options = t(lang, ndr.reason === 'CUSTOMER_REFUSED' ? 'prompt_REFUSED' : 'options_default');
    return say('no_promise', { options: ndr.reason === 'CUSTOMER_REFUSED' ? options : say('options_default') });
  }

  function unclear(off) {
    state.unclear = (state.unclear || 0) + 1;
    if (state.unclear >= MAX_UNCLEAR) return handoff('handoff_unclear', 'REPEATED_UNCLEAR');
    return out(say(off ? 'redirect' : 'clarify', { prompt: prompt() }));
  }

  function startGoalFromReason() {
    switch (ndr.reason) {
      case 'ADDRESS_ISSUE':
        state.goal = 'ADDRESS';
        state.stage = 'COLLECTING';
        return runGoal('ADDRESS');
      case 'COD_NOT_READY':
        return out(say('open_COD_NOT_READY', { amount: ndr.amount }));
      case 'CUSTOMER_REFUSED':
        return out(say('open_CUSTOMER_REFUSED'));
      default:
        state.goal = 'RESCHEDULE';
        state.stage = 'COLLECTING';
        return runGoal('RESCHEDULE');
    }
  }

  /** Copies new details from the message into state.slots. Returns true if any slot changed. */
  function absorb(g, s, st, c) {
    const slots = st.slots;
    let changed = false;
    const set = (k, v) => {
      if (v !== undefined && v !== null && slots[k] !== v) {
        slots[k] = v;
        changed = true;
      }
    };
    if (g === 'RESCHEDULE') {
      if (s.date) set('date', s.date);
      if (s.slot) set('slot', s.slot);
    } else if (g === 'ADDRESS') {
      if (s.address.line1) set('line1', s.address.line1);
      if (s.address.landmark) set('landmark', s.address.landmark);
      if (s.address.pincode) {
        if (slots.pincode !== s.address.pincode) slots.pincodeChecked = null;
        set('pincode', s.address.pincode);
      }
      if (s.address.pincodeRaw && !s.address.pincode) {
        slots.pincodeBad = s.address.pincodeRaw;
        slots.pincode = null;
        changed = true;
      }
      if (s.noLandmark && st.awaiting === 'landmark') {
        slots.landmark = '';
        slots.landmarkSkipped = true;
      }
    }
    return changed;
  }

  async function runGoal(g) {
    if (g === 'RESCHEDULE') return runReschedule();
    if (g === 'ADDRESS') return runAddress();
    if (g === 'PREPAID') {
      state.stage = 'CONFIRMING';
      events.push({ type: 'PROPOSAL', detail: 'Switch to prepaid' });
      return out(say('confirm_prepaid', { amount: ndr.amount }));
    }
    state.stage = 'CONFIRMING';
    events.push({ type: 'PROPOSAL', detail: 'Return to origin' });
    return out(say('confirm_rto'));
  }

  function runReschedule() {
    const s = state.slots;
    if (s.date) {
      const v = validateReattemptDate(s.date, today);
      if (!v.ok) {
        s.date = null;
        state.awaiting = 'date';
        state.stage = 'COLLECTING';
        const options = validWindow(today).map((d) => fmtDate(d, lang)).join(', ');
        const key = v.reason === 'SUNDAY' ? 'date_sunday' : v.reason === 'PAST' ? 'date_past' : 'date_range';
        return out(say(key, { options }));
      }
    }
    if (!s.date && !s.slot) { state.awaiting = 'date'; return out(say('ask_date_slot')); }
    if (!s.date) { state.awaiting = 'date'; return out(say('ask_date')); }
    if (!s.slot) { state.awaiting = 'slot'; return out(say('ask_slot', { date: fmtDate(s.date, lang) })); }
    state.stage = 'CONFIRMING';
    state.awaiting = null;
    events.push({ type: 'PROPOSAL', detail: `Re-attempt ${s.date} ${s.slot}` });
    return out(say('confirm_reschedule', { date: fmtDate(s.date, lang), slot: fmtSlot(s.slot, lang) }));
  }

  async function runAddress() {
    const s = state.slots;
    if (s.pincodeBad) {
      const bad = s.pincodeBad;
      s.pincodeBad = null;
      state.awaiting = 'pincode';
      return out(say('pincode_invalid', { pin: bad }));
    }
    if (s.pincode && s.pincodeChecked !== s.pincode) {
      try {
        const res = await tms.checkPincode(s.pincode);
        if (res && res.valid === false) {
          const bad = s.pincode;
          s.pincode = null;
          state.awaiting = 'pincode';
          return out(say('pincode_invalid', { pin: bad }));
        }
        if (res && res.serviceable === false) {
          const bad = s.pincode;
          s.pincode = null;
          state.awaiting = 'pincode';
          events.push({ type: 'PINCODE_UNSERVICEABLE', detail: 'Pincode not serviceable' });
          return out(say('pincode_unserviceable', { pin: bad }));
        }
        s.pincodeChecked = s.pincode;
      } catch (err) {
        events.push({ type: 'PINCODE_CHECK_SKIPPED', detail: String(err.code || err.message) });
        s.pincodeChecked = s.pincode;
      }
    }
    const missing = [];
    if (!s.line1) missing.push('part_line1');
    if (s.line1 && !/\d/.test(s.line1)) {
      s.line1 = null;
      state.awaiting = 'line1';
      return out(say('ask_line1_digit'));
    }
    if (s.landmark === undefined || s.landmark === null) missing.push('part_landmark');
    if (!s.pincode) missing.push('part_pincode');
    if (missing.length) {
      state.awaiting = missing[0].replace('part_', '');
      const parts = missing.map((m) => say(m)).join(say('and'));
      return out(say('ask_address_missing', { parts }));
    }
    state.stage = 'CONFIRMING';
    state.awaiting = null;
    events.push({ type: 'PROPOSAL', detail: 'Update address' });
    return out(
      say('confirm_address', { line1: s.line1, landmark: s.landmark, city: ndr.city || '', pincode: s.pincode }),
    );
  }

  /** Customer said YES to the proposal: perform the TMS write. */
  async function confirmAndWrite() {
    const s = state.slots;
    events.push({ type: 'CUSTOMER_CONFIRMED', detail: 'Customer confirmed the read-back' });
    try {
      if (goal === 'RESCHEDULE') {
        await tms.write('reattempt', { date: s.date, slot: s.slot, note: 'Confirmed by customer on chat' }, `${ctx.convId}:reattempt:${s.date}:${s.slot}`);
        return out(say('done_reschedule', { date: fmtDate(s.date, lang), slot: fmtSlot(s.slot, lang) }), { status: 'RESOLVED', outcome: 'RESCHEDULED' });
      }
      if (goal === 'ADDRESS') {
        const payload = { line1: s.line1, landmark: s.landmark || '', city: ndr.city || '', pincode: s.pincode };
        await tms.write('address', payload, `${ctx.convId}:address:${sha256(JSON.stringify(payload)).slice(0, 12)}`);
        return out(say('done_address'), { status: 'RESOLVED', outcome: 'ADDRESS_UPDATED' });
      }
      if (goal === 'PREPAID') {
        const res = await tms.write('prepaid', {}, `${ctx.convId}:prepaid`);
        const link = res?.payment_link;
        return out(link ? say('done_prepaid', { link }) : say('done_prepaid_nolink'), { status: 'RESOLVED', outcome: 'PREPAID_SWITCHED' });
      }
      if (goal === 'RTO') {
        await tms.write('rto', { reason: 'CUSTOMER_REFUSED' }, `${ctx.convId}:rto`);
        return out(say('done_rto'), { status: 'RESOLVED', outcome: 'RTO_CONFIRMED' });
      }
    } catch (err) {
      return writeFailed(err);
    }
    return out(say('reconfirm'));
  }

  function writeFailed(err) {
    events.push({ type: 'TMS_WRITE_FAILED', detail: `${err.status || ''} ${err.code || err.message}`.trim() });
    // The TMS refused the value (422): ask for a different one. Anything else: keep the proposal
    // and let the customer retry; the same idempotency key makes a retry safe.
    if (err.status === 422) {
      const s = state.slots;
      state.stage = 'COLLECTING';
      if (goal === 'RESCHEDULE') {
        s.date = null;
        state.awaiting = 'date';
        const options = validWindow(today).map((d) => fmtDate(d, lang)).join(', ');
        return out([say('write_rejected'), say('date_range', { options })].join(' '));
      }
      if (goal === 'ADDRESS') {
        const bad = s.pincode;
        s.pincode = null;
        s.pincodeChecked = null;
        state.awaiting = 'pincode';
        return out(bad ? say('pincode_invalid', { pin: bad }) : say('write_rejected'));
      }
      return handoff('handoff', 'TMS_REJECTED');
    }
    return out(say('write_retry'));
  }
}

module.exports = { step, newState, buildOpening, normalizeLanguage };


