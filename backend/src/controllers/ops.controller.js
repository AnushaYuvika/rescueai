const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const TimelineEvent = require('../models/timeline.model');
const { Ndr, BrandConfig, WriteLog } = require('../models/support.models');
const engine = require('../services/conversationEngine');
const { syncNdrs, contactNdr } = require('../services/ndrSync');
const { getTmsClient } = require('../tms/client');
const { getBrandConfig, setBrandOverride, ALL_ACTIONS, ALL_LANGS } = require('../agent/brands');
const { usage: llmUsage } = require('../agent/llm');
const voice = require('../agent/voiceScript');
const { istDate, addDays } = require('../lib/time');
const { quota } = require('../middleware/ops.Auth');
const { decrypt } = require('../lib/crypto');
const { maskPhone } = require('../lib/pii');
const log = require('../lib/log');

const COST = {
  perMessageInr: Number(process.env.COST_PER_MESSAGE_INR) || 0.35,
  perLlmCallInr: Number(process.env.COST_PER_LLM_CALL_INR) || 0.02,
};
const RESCUED = ['RESCHEDULED', 'ADDRESS_UPDATED', 'PREPAID_SWITCHED'];

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    const status = err.statusCode || (err.name === 'TmsError' ? 502 : 500);
    log.error(`Ops API ${req.method} ${req.path}: ${err.code || err.message}`);
    res.status(status).json({ success: false, message: status === 500 ? 'Internal error' : err.message });
  }
};

const validId = (id) => mongoose.Types.ObjectId.isValid(id);
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });

function present(c) {
  return {
    id: String(c._id),
    awb: c.awb,
    source: c.source,
    status: c.status,
    outcome: c.outcome,
    language: c.language,
    brand: c.ndr?.brand,
    reasonCode: c.ndr?.reasonCode,
    customerName: c.ndr?.customerName,
    city: c.ndr?.city,
    codAmount: c.ndr?.codAmount,
    phone: c.phoneLast4 ? `••••••${c.phoneLast4}` : null,
    attemptedAt: c.ndr?.attemptedAt,
    firstContactAt: c.firstContactAt,
    lastMessageAt: c.lastMessageAt,
    lastCustomerMessageAt: c.lastCustomerMessageAt,
    resolvedAt: c.resolvedAt,
    reminderSentAt: c.reminderSentAt,
    humanTakeover: c.humanTakeover,
    assignedTo: c.assignedTo,
    handoffReason: c.handoffReason,
    unreadForOps: c.unreadForOps,
    goal: c.state?.goal || null,
    stage: c.state?.stage || null,
    chatPath: `/chat/${c._id}?token=${c.chatToken}`,
    voice: c.voiceCallStatus ? { status: c.voiceCallStatus, duration: c.voiceCallDuration } : null,
    needsAttention: c.status === 'HANDED_OFF' && c.humanTakeover === false,
  };
}

// ---- conversations -----------------------------------------------------------------------------

const listConversations = wrap(async (req, res) => {
  const q = req.query;
  // Ignore documents written by the pre-rewrite schema (they have no NDR snapshot).
  const filter = { 'ndr.reasonCode': { $exists: true } };
  for (const k of ['status', 'language', 'outcome', 'source']) if (q[k]) filter[k] = String(q[k]);
  if (q.reason) filter['ndr.reasonCode'] = String(q.reason);
  if (q.brand) filter['ndr.brand'] = String(q.brand);
  if (q.excludeEval === 'true' && !q.source) filter.source = { $ne: 'eval' };
  if (q.attention === 'true') Object.assign(filter, { status: 'HANDED_OFF', humanTakeover: false });
  if (q.q) {
    const rx = new RegExp(String(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ awb: rx }, { 'ndr.customerName': rx }, { 'ndr.brand': rx }];
  }
  const limit = Math.min(Number(q.limit) || 50, 200);
  const page = Math.max(Number(q.page) || 1, 1);
  const [items, total] = await Promise.all([
    Conversation.find(filter).sort({ lastMessageAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Conversation.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, data: items.map(present) });
});

const getConversation = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await Conversation.findById(req.params.id).lean();
  if (!conv) return bad(res, 'Conversation not found', 404);
  const [messages, timeline] = await Promise.all([
    Message.find({ conversation: conv._id }).sort({ createdAt: 1 }).lean(),
    TimelineEvent.find({ awb: conv.awb, tenant: conv.tenant }).sort({ at: 1 }).lean(),
  ]);
  res.json({
    success: true,
    conversation: present(conv),
    messages: messages.map((m) => ({ id: String(m._id), sender: m.sender, kind: m.kind, text: m.text, author: m.author, channel: m.channel, at: m.createdAt })),
    timeline: timeline.map((t) => ({ id: String(t._id), type: t.type, detail: t.detail, actor: t.actor, at: t.at })),
  });
});

/** Timeline for one shipment: our events merged with what the TMS recorded. */
const getShipmentTimeline = wrap(async (req, res) => {
  const awb = req.params.awb;
  const ours = await TimelineEvent.find({ awb }).sort({ at: 1 }).lean();
  let shipment = null;
  let tmsError = null;
  const conv = await Conversation.findOne({ awb }).sort({ createdAt: -1 });
  try {
    shipment = await getTmsClient().getShipment(awb, conv ? engine.apiKeyFor(conv) : undefined);
  } catch (err) {
    tmsError = err.code || err.message;
  }
  const merged = [
    ...ours.map((t) => ({ source: 'RescueAI', type: t.type, detail: t.detail, actor: t.actor, at: t.at })),
    ...(shipment?.timeline || []).filter((t) => !(t.event === 'DELIVERY_FAILED' && ours.some((o) => o.type === 'NDR_RECEIVED'))).map((t) => ({ source: 'TMS', type: t.event, detail: t.detail, actor: 'TMS', at: t.at })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  res.json({ success: true, awb, shipment, tmsError, timeline: merged });
});

const takeover = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await engine.takeover(req.params.id, String(req.body?.author || 'Ops agent').slice(0, 40));
  res.json({ success: true, conversation: present(conv) });
});

const reply = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const text = String(req.body?.text || '').trim();
  if (!text) return bad(res, 'Message text is required');
  const m = await engine.humanReply(req.params.id, text, String(req.body?.author || 'Ops agent').slice(0, 40));
  res.json({ success: true, message: { id: String(m._id), sender: m.sender, text: m.text, at: m.createdAt } });
});

const release = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await engine.releaseToBot(req.params.id);
  res.json({ success: true, conversation: present(conv) });
});

const resolve = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await engine.resolveManually(req.params.id, { note: req.body?.note });
  res.json({ success: true, conversation: present(conv) });
});

/** Demo helper: send the reminder now instead of waiting 30 minutes. */
const remindNow = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await Conversation.findById(req.params.id);
  if (!conv) return bad(res, 'Conversation not found', 404);
  if (conv.status !== 'ACTIVE') return bad(res, 'Only active conversations can be reminded', 409);
  if (conv.reminderSentAt) return bad(res, 'The one reminder was already sent. Escalate to the ops team instead.', 409);
  await engine.sendReminder(conv);
  res.json({ success: true });
});

const escalateNow = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await Conversation.findById(req.params.id);
  if (!conv) return bad(res, 'Conversation not found', 404);
  if (conv.status !== 'ACTIVE') return bad(res, 'Only active conversations can be escalated', 409);
  await engine.escalateNoReply(conv);
  res.json({ success: true });
});

// ---- NDR feed ----------------------------------------------------------------------------------

const listNdrs = wrap(async (req, res) => {
  const q = req.query;
  const filter = { tenant: engine.defaultTenant() };
  if (q.reason) filter.reasonCode = String(q.reason);
  if (q.brand) filter.brand = String(q.brand);
  if (q.contacted === 'true') filter.conversation = { $ne: null };
  if (q.contacted === 'false') filter.conversation = null;
  if (q.q) filter.awb = new RegExp(String(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const limit = Math.min(Number(q.limit) || 50, 200);
  const page = Math.max(Number(q.page) || 1, 1);
  const [items, total, brands] = await Promise.all([
    Ndr.find(filter).sort({ attemptedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Ndr.countDocuments(filter),
    Ndr.distinct('brand', { tenant: filter.tenant }),
  ]);
  res.json({
    success: true,
    total,
    page,
    brands: brands.filter(Boolean).sort(),
    data: items.map((n) => ({
      id: String(n._id), awb: n.awb, ndrId: n.ndrId, brand: n.brand, reasonCode: n.reasonCode, courierRemark: n.courierRemark,
      attemptNo: n.attemptNo, attemptedAt: n.attemptedAt, paymentMode: n.paymentMode, codAmount: n.codAmount,
      customerName: n.customerName, phone: n.phoneLast4 ? `••••••${n.phoneLast4}` : null, city: n.city,
      preferredLanguage: n.preferredLanguage, conversationId: n.conversation ? String(n.conversation) : null,
    })),
  });
});

const syncFeed = wrap(async (req, res) => {
  if (!quota(req, 'sync', 6)) return bad(res, 'Demo limit reached for syncing. The feed is already loaded, or try again in an hour.', 429);
  const r = await syncNdrs({ maxPages: Number(req.body?.maxPages) || 40 });
  res.json({ success: true, ...r });
});

const contact = wrap(async (req, res) => {
  if (!quota(req, 'conversations', 40)) return bad(res, 'Demo limit reached (40 conversations per hour). Try again later.', 429);
  if (!validId(req.params.id)) return bad(res, 'Invalid NDR id');
  const doc = await Ndr.findById(req.params.id);
  if (!doc) return bad(res, 'NDR not found', 404);
  const r = await contactNdr(doc, { source: 'ops' });
  if (r.blocked) return bad(res, 'This customer opted out. They cannot be contacted.', 409);
  res.json({ success: true, created: r.created, conversationId: String(r.conversation._id) });
});

/** Demo Studio: create a fresh NDR in the sandbox and open a conversation for it. */
const demoStart = wrap(async (req, res) => {
  if (!quota(req, 'conversations', 40)) return bad(res, 'Demo limit reached (40 conversations per hour). Try again later.', 429);
  const { reason_code: reason, language, customer_name: name } = req.body || {};
  const reasons = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'];
  if (!reasons.includes(reason)) return bad(res, `reason_code must be one of ${reasons.join(', ')}`);
  const lang = ['en', 'hi', 'ta', null, undefined, 'hinglish'].includes(language) ? language : 'en';
  const ndr = await getTmsClient().createSandboxNdr(
    { reason_code: reason, language: lang === 'hinglish' ? null : lang, customer_name: String(name || 'Demo Customer').slice(0, 40) },
    process.env.TMS_API_KEY,
  );
  if (lang === 'hinglish') ndr.customer.preferred_language = 'hinglish';
  const r = await engine.startConversation(ndr, { source: 'demo', apiKey: process.env.TMS_API_KEY });
  if (r.blocked) return bad(res, 'Customer opted out', 409);
  res.json({ success: true, conversation: present(r.conversation) });
});

// ---- metrics -----------------------------------------------------------------------------------

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const minutes = (ms) => Number((ms / 60000).toFixed(1));
const tally = (items, fn) => {
  const out = {};
  for (const i of items) {
    const k = fn(i) || 'Unknown';
    out[k] = (out[k] || 0) + 1;
  }
  return out;
};

/** Contacted and recovered per IST day over the last `days` days, from real conversations only. */
function dailyTrend(all, days) {
  const today = istDate();
  const out = [];
  const index = {};
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    index[date] = { date, contacted: 0, recovered: 0 };
    out.push(index[date]);
  }
  for (const c of all) {
    const bucket = index[istDate(new Date(c.firstContactAt))];
    if (!bucket) continue;
    bucket.contacted += 1;
    if (RESCUED.includes(c.outcome)) bucket.recovered += 1;
  }
  return out;
}

const metrics = wrap(async (req, res) => {
  const filter = { 'ndr.reasonCode': { $exists: true } };
  if (req.query.source) filter.source = String(req.query.source);
  else if (req.query.includeEval !== 'true') filter.source = { $ne: 'eval' };
  const all = await Conversation.find(filter).lean();

  const contacted = all.length;
  const replied = all.filter((c) => c.lastCustomerMessageAt).length;
  const resolved = all.filter((c) => c.status === 'RESOLVED');
  const rescued = all.filter((c) => RESCUED.includes(c.outcome));
  const rto = all.filter((c) => c.outcome === 'RTO_CONFIRMED').length;
  // Clamp at 0: sandbox attempt times can be a little ahead of our clock.
  const fromFailure = rescued.filter((c) => c.resolvedAt).map((c) => Math.max(0, new Date(c.resolvedAt) - new Date(c.ndr?.attemptedAt || c.firstContactAt)));
  const fromContact = rescued.filter((c) => c.resolvedAt).map((c) => new Date(c.resolvedAt) - new Date(c.firstContactAt));
  const messages = all.reduce((s, c) => s + (c.cost?.agentMessages || 0), 0);
  const llmCalls = all.reduce((s, c) => s + (c.cost?.llmCalls || 0), 0);
  const totalCost = messages * COST.perMessageInr + llmCalls * COST.perLlmCallInr;

  const tms = getTmsClient().stats;
  res.json({
    success: true,
    data: {
      contacted,
      replied,
      replyRatePct: contacted ? Number(((replied / contacted) * 100).toFixed(1)) : 0,
      active: all.filter((c) => c.status === 'ACTIVE').length,
      resolved: resolved.length,
      rescued: rescued.length,
      rescuedPct: contacted ? Number(((rescued.length / contacted) * 100).toFixed(1)) : 0,
      rtoConfirmed: rto,
      handedOff: all.filter((c) => c.status === 'HANDED_OFF').length,
      needsAttention: all.filter((c) => c.status === 'HANDED_OFF' && !c.humanTakeover).length,
      optedOut: all.filter((c) => c.status === 'OPTED_OUT').length,
      closed: all.filter((c) => c.status === 'CLOSED').length,
      remindersSent: all.filter((c) => c.reminderSentAt).length,
      medianMinutesToResolve: fromFailure.length ? minutes(median(fromFailure)) : null,
      medianMinutesFromContact: fromContact.length ? minutes(median(fromContact)) : null,
      trend: dailyTrend(all, 14),
      byOutcome: tally(all.filter((c) => c.outcome), (c) => c.outcome),
      byReason: tally(all, (c) => c.ndr?.reasonCode),
      byLanguage: tally(all, (c) => c.language),
      byBrand: tally(all, (c) => c.ndr?.brand),
      cost: {
        assumptions: COST,
        agentMessages: messages,
        llmCalls,
        totalInr: Number(totalCost.toFixed(2)),
        perRescuedInr: rescued.length ? Number((totalCost / rescued.length).toFixed(2)) : null,
      },
      integration: { tms: { ...tms }, llm: { ...llmUsage, enabled: Boolean(process.env.LLM_API_KEY) } },
    },
  });
});

// ---- brands, eval, health ----------------------------------------------------------------------

const listBrands = wrap(async (req, res) => {
  const [fromNdrs, fromConvs] = await Promise.all([Ndr.distinct('brand'), Conversation.distinct('ndr.brand')]);
  const names = [...new Set([...fromNdrs, ...fromConvs].filter(Boolean))].sort();
  res.json({ success: true, options: { tones: ['friendly', 'formal', 'concise'], actions: ALL_ACTIONS, languages: ALL_LANGS }, data: names.map(getBrandConfig) });
});

const updateBrand = wrap(async (req, res) => {
  const brand = String(req.params.brand || '').slice(0, 60);
  if (!brand) return bad(res, 'Brand is required');
  const cfg = setBrandOverride(brand, req.body || {});
  await BrandConfig.updateOne({ brand }, { $set: { brand, tone: cfg.tone, allowedActions: cfg.allowedActions, languages: cfg.languages, reminderAfterMinutes: cfg.reminderAfterMinutes } }, { upsert: true });
  res.json({ success: true, data: cfg });
});

const evalReport = wrap(async (req, res) => {
  const file = path.join(__dirname, '../../eval/report.json');
  if (!fs.existsSync(file)) return bad(res, 'No eval report yet. Run: npm run eval', 404);
  res.json({ success: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) });
});

const writes = wrap(async (req, res) => {
  const items = await WriteLog.find({}).sort({ updatedAt: -1 }).limit(50).lean();
  res.json({ success: true, data: items.map((w) => ({ key: w.key, awb: w.awb, kind: w.kind, status: w.status, attempts: w.attempts, reconciled: w.reconciled, at: w.updatedAt })) });
});


// ---- simulated outbound voice call (Demo Studio) -------------------------------------------------
// Same flow as the Twilio call (reminder first, then a call), but the audio runs in the browser, so
// it needs no Twilio account. Speech goes through the same engine as the chat.

const voiceStart = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await Conversation.findById(req.params.id);
  if (!conv) return bad(res, 'Conversation not found', 404);
  if (conv.optedOut || conv.status === 'OPTED_OUT') return bad(res, 'Customer opted out. They cannot be called.', 409);
  if (conv.status !== 'ACTIVE') return bad(res, 'Only live conversations can be called', 409);
  conv.voiceCallStatus = 'in-progress';
  conv.voiceCallAttemptedAt = new Date();
  conv.voiceCallUpdatedAt = new Date();
  await conv.save();
  await engine.addTimeline(conv, 'VOICE_CALL_STARTED', 'Outbound call started (simulated, no Twilio)', 'AGENT');
  res.json({ success: true, language: conv.language, locale: voice.locale(conv.language), greeting: voice.greeting(conv.language) });
});

const voiceTurn = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const speech = String(req.body?.speech || '').trim();
  if (!speech) return bad(res, 'No speech received');
  const r = await engine.handleCustomerMessage(req.params.id, speech, { channel: 'voice' });
  const lang = (await Conversation.findById(req.params.id).select('language').lean())?.language || 'English';
  const reply = r.messages.map((m) => voice.forVoice(m.text, lang)).join(' ');
  res.json({ success: true, status: r.status, outcome: r.outcome, language: lang, locale: voice.locale(lang), reply, silent: r.messages.length === 0, goodbye: voice.goodbye(lang) });
});

const voiceEnd = wrap(async (req, res) => {
  if (!validId(req.params.id)) return bad(res, 'Invalid conversation id');
  const conv = await Conversation.findById(req.params.id);
  if (!conv) return bad(res, 'Conversation not found', 404);
  const noAnswer = req.body?.result === 'no-answer';
  const seconds = Math.max(0, Math.min(Number(req.body?.seconds) || 0, 3600));
  conv.voiceCallStatus = noAnswer ? 'no-answer' : 'completed';
  conv.voiceCallDuration = seconds;
  conv.voiceCallUpdatedAt = new Date();
  await conv.save();
  await engine.addTimeline(conv, 'VOICE_CALL_ENDED', noAnswer ? 'Call not answered' : `Call ended after ${seconds}s`, 'AGENT');
  // Chat reminder, then a call, then nobody answered: it goes to the ops team.
  if (noAnswer && conv.status === 'ACTIVE') await engine.escalateNoReply(await Conversation.findById(conv._id));
  res.json({ success: true, escalated: noAnswer && conv.status === 'ACTIVE' });
});
const ping = (req, res) => res.json({ success: true, role: req.auth?.role || 'admin' });

module.exports = {
  listConversations, getConversation, getShipmentTimeline, takeover, reply, release, resolve, remindNow, escalateNow,
  listNdrs, syncFeed, contact, demoStart, metrics, listBrands, updateBrand, evalReport, writes, ping, voiceStart, voiceTurn, voiceEnd,
};





