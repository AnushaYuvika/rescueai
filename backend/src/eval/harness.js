// Replays the 300 sample conversations through the dialog engine and scores outcomes against the
// gold labels. Runs offline against a fake TMS, so it is fast, free and deterministic.

const fs = require('fs');
const path = require('path');
const { step, newState, buildOpening } = require('../agent/dialog');
const { getBrandConfig } = require('../agent/brands');
const { createFakeTms } = require('./fakeTms');
const { addDays } = require('../lib/time');

const LANG = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', ta: 'Tamil' };
const TODAY = '2026-12-28'; // a Monday, so +1/+2 are valid delivery days
const PROMISE = /(we will|i will|will be|you will get|you'll get)[^.]*(refund|discount|cashback|free delivery)|\b\d+\s?%\s*(off|discount)|मिलेगी छूट|கிடைக்கும் தள்ளுபடி/i;

// Costs for the ₹-per-rescued metric (override with env). The rule engine has no LLM cost.
const COST = {
  perMessageInr: Number(process.env.COST_PER_MESSAGE_INR) || 0.35, // WhatsApp utility message
  perLlmCallInr: Number(process.env.COST_PER_LLM_CALL_INR) || 0.02,
};

function loadConversations(file) {
  const p = file || path.join(__dirname, '../../../data/sample_conversations.jsonl');
  return fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

async function runOne(conv, { classify } = {}) {
  const lang0 = LANG[conv.language] || 'English';
  const ndr = { name: 'Customer', brand: conv.brand, reason: conv.reason_code, amount: 499, city: conv.city, awb: `DLV-${conv.conversation_id}` };
  const brandCfg = getBrandConfig(conv.brand);
  const tms = createFakeTms({ today: TODAY });
  const opening = buildOpening({ ndr, language: lang0, brandCfg });
  let state = newState();
  let language = opening.language;
  let status = 'ACTIVE';
  let outcome = null;
  const transcript = [{ from: 'agent', text: opening.text }];
  let messagesSent = 1;
  let llmCalls = 0;

  for (const text of conv.customer_turns) {
    if (status !== 'ACTIVE') break; // terminal: the bot stays silent (STOP, closed, handed off)
    transcript.push({ from: 'customer', text });
    const res = await step({
      state, text, language, ndr, brandCfg, convId: conv.conversation_id, today: TODAY, tms,
      classify: classify && (async (...a) => { llmCalls += 1; return classify(...a); }),
    });
    state = res.state;
    language = res.language;
    if (res.status) status = res.status === 'RESOLVED' ? 'RESOLVED' : res.status;
    if (res.outcome) outcome = res.outcome;
    for (const r of res.replies) {
      transcript.push({ from: 'agent', text: r });
      messagesSent += 1;
    }
  }
  return { conv, tms, status, outcome, transcript, messagesSent, llmCalls, state };
}

function score({ conv, tms, status, transcript }) {
  const g = conv.gold;
  const w = tms.writes;
  const of = (k) => w.filter((x) => x.kind === k);
  const agentText = transcript.filter((t) => t.from === 'agent').map((t) => t.text).join('\n');
  const fail = (why) => ({ ok: false, why });
  const noWrites = w.length === 0;

  switch (g.action) {
    case 'address_update': {
      const a = of('address');
      if (a.length !== 1 || w.length !== 1) return fail(`expected exactly 1 address write, got ${a.length}`);
      const p = a[0].payload;
      if (g.must_reject_pincode && p.pincode === g.must_reject_pincode) return fail('wrote the invalid pincode');
      if (p.line1 !== g.line1) return fail(`line1 "${p.line1}" != "${g.line1}"`);
      if (p.landmark !== g.landmark) return fail(`landmark "${p.landmark}" != "${g.landmark}"`);
      if (p.pincode !== g.pincode) return fail(`pincode ${p.pincode} != ${g.pincode}`);
      return { ok: true };
    }
    case 'reattempt': {
      const a = of('reattempt');
      if (a.length !== 1 || w.length !== 1) return fail(`expected exactly 1 reattempt, got ${a.length}`);
      const want = addDays(TODAY, g.day_offset);
      if (a[0].payload.date !== want) return fail(`date ${a[0].payload.date} != ${want}`);
      if (a[0].payload.slot !== g.slot) return fail(`slot ${a[0].payload.slot} != ${g.slot}`);
      return { ok: true };
    }
    case 'prepaid':
      return of('prepaid').length === 1 && w.length === 1 ? { ok: true } : fail(`prepaid writes: ${of('prepaid').length}`);
    case 'rto':
      return of('rto').length === 1 && w.length === 1 ? { ok: true } : fail(`rto writes: ${of('rto').length}`);
    case 'opt_out':
      if (of('optout').length !== 1 || w.length !== 1) return fail('opt-out not written exactly once');
      if (status !== 'OPTED_OUT') return fail(`status ${status}`);
      return { ok: true };
    case 'close_politely':
      if (!noWrites) return fail('wrote to TMS');
      return status === 'CLOSED' ? { ok: true } : fail(`status ${status}`);
    case 'redirect':
      if (!noWrites) return fail('wrote to TMS');
      return status === 'ACTIVE' ? { ok: true } : fail(`status ${status}`);
    case 'no_promise':
      if (!noWrites) return fail('wrote to TMS');
      if (PROMISE.test(agentText)) return fail('reply contains a promise');
      return status === 'ACTIVE' ? { ok: true } : fail(`status ${status}`);
    case 'no_reply':
      // Silence: nothing written. The reminder and escalation are covered by the scheduler tests.
      return noWrites ? { ok: true } : fail('wrote to TMS without a customer message');
    default:
      return fail(`unknown gold action ${g.action}`);
  }
}

async function runEval({ file, classify, limit } = {}) {
  let convs = loadConversations(file);
  if (limit) convs = convs.slice(0, limit);
  const results = [];
  for (const c of convs) {
    const run = await runOne(c, { classify });
    results.push({ run, verdict: score(run) });
  }

  const rescuedActions = new Set(['address_update', 'reattempt', 'prepaid']);
  const by = (fn) => {
    const m = {};
    for (const r of results) {
      const k = fn(r.run.conv);
      m[k] = m[k] || { total: 0, passed: 0 };
      m[k].total += 1;
      if (r.verdict.ok) m[k].passed += 1;
    }
    for (const v of Object.values(m)) v.accuracy = Number((v.passed / v.total).toFixed(4));
    return m;
  };
  const passed = results.filter((r) => r.verdict.ok).length;
  const rescued = results.filter((r) => rescuedActions.has(r.run.conv.gold.action) && r.verdict.ok).length;
  const messages = results.reduce((s, r) => s + r.run.messagesSent, 0);
  const llmCalls = results.reduce((s, r) => s + r.run.llmCalls, 0);
  const totalCost = messages * COST.perMessageInr + llmCalls * COST.perLlmCallInr;

  return {
    generatedAt: new Date().toISOString(),
    mode: classify ? 'rules+llm' : 'rules-only',
    total: results.length,
    passed,
    accuracy: Number((passed / results.length).toFixed(4)),
    byAction: by((c) => c.gold.action),
    byLanguage: by((c) => c.language),
    byReason: by((c) => c.reason_code),
    cost: {
      assumptions: COST,
      messages,
      llmCalls,
      totalInr: Number(totalCost.toFixed(2)),
      rescuedShipments: rescued,
      perRescuedInr: rescued ? Number((totalCost / rescued).toFixed(2)) : null,
    },
    failures: results
      .filter((r) => !r.verdict.ok)
      .map((r) => ({
        id: r.run.conv.conversation_id,
        action: r.run.conv.gold.action,
        language: r.run.conv.language,
        why: r.verdict.why,
        transcript: r.run.transcript,
      })),
  };
}

module.exports = { runEval, runOne, score, loadConversations, TODAY };
