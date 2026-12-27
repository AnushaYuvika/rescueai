const mongoose = require('mongoose');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const TimelineEvent = require('../models/timeline.model');
const { WriteLog, OptOut } = require('../models/support.models');
const { step, newState, buildOpening, normalizeLanguage } = require('../agent/dialog');
const { getBrandConfig } = require('../agent/brands');
const { analyze } = require('../agent/nlu');
const { t } = require('../agent/replies');
const { classify } = require('../agent/llm');
const { getTmsClient } = require('../tms/client');
const { istDate } = require('../lib/time');
const { encrypt, decrypt, sha256, randomToken } = require('../lib/crypto');
const { maskPhone } = require('../lib/pii');
const log = require('../lib/log');

const tenantOf = (apiKey) => sha256(apiKey).slice(0, 12);
const defaultTenant = () => (process.env.TMS_API_KEY ? tenantOf(process.env.TMS_API_KEY) : 'default');

// ---- per-conversation serialisation ----------------------------------------------------------
// One customer message is processed at a time. If the same text arrives again while the first copy
// is still running (a client retry), both callers get the first result instead of running twice.
const chains = new Map();
const inFlight = new Map();

function withLock(id, fn) {
  const prev = chains.get(id) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  chains.set(id, run);
  run.finally(() => {
    if (chains.get(id) === run) chains.delete(id);
  }).catch(() => {});
  return run;
}

// ---- helpers -----------------------------------------------------------------------------------

async function addTimeline(conv, type, detail = '', actor = 'SYSTEM', at = new Date()) {
  await TimelineEvent.create({ awb: conv.awb, tenant: conv.tenant, conversation: conv._id, type, detail, actor, at });
}

function apiKeyFor(conv) {
  return decrypt(conv.keyEnc) || process.env.TMS_API_KEY || null;
}

function ndrView(conv) {
  const full = String(conv.ndr?.customerName || '').trim();
  return {
    names: [full, ...full.split(/\s+/)].filter((n) => n.length > 1), // masked out of every LLM prompt
    name: String(conv.ndr?.customerName || 'there').split(' ')[0],
    brand: conv.ndr?.brand,
    reason: conv.ndr?.reasonCode,
    amount: conv.ndr?.codAmount,
    city: conv.ndr?.city,
    awb: conv.awb,
  };
}

async function saveAgentMessage(conv, text, kind = 'MESSAGE', channel = 'chat') {
  const m = await Message.create({ conversation: conv._id, sender: 'AGENT', text, kind, channel });
  conv.lastAgentMessageAt = m.createdAt;
  conv.lastMessageAt = m.createdAt;
  conv.cost.agentMessages += 1;
  return m;
}

// ---- TMS adapter: idempotent, logged, reconciled ---------------------------------------------

function verifyApplied(kind, payload, shipment) {
  if (!shipment) return false;
  switch (kind) {
    case 'reattempt':
      return shipment.next_attempt?.date === payload.date && shipment.next_attempt?.slot === payload.slot;
    case 'address':
      return shipment.address?.pincode === payload.pincode && shipment.address?.line1 === payload.line1;
    case 'prepaid':
      return String(shipment.payment_mode || '').toUpperCase().startsWith('PREPAID');
    case 'rto':
      return /RTO/i.test(String(shipment.status || ''));
    case 'optout':
      return shipment.opted_out === true;
    default:
      return false;
  }
}

function makeTmsAdapter(conv, client = getTmsClient()) {
  const apiKey = apiKeyFor(conv);
  const awb = conv.awb;
  const calls = {
    reattempt: (p, k) => client.reattempt(awb, p, { apiKey, idempotencyKey: k }),
    address: (p, k) => client.updateAddress(awb, p, { apiKey, idempotencyKey: k }),
    prepaid: (p, k) => client.switchToPrepaid(awb, { apiKey, idempotencyKey: k }),
    rto: (p, k) => client.confirmRto(awb, p, { apiKey, idempotencyKey: k }),
    optout: (p, k) => client.optOut(awb, { apiKey, idempotencyKey: k }),
  };

  return {
    checkPincode: (pin) => client.checkPincode(pin, apiKey),

    async write(kind, payload, key) {
      const prior = await WriteLog.findOne({ key });
      if (prior?.status === 'SUCCESS') return prior.response; // already done: never send twice
      await WriteLog.updateOne(
        { key },
        { $setOnInsert: { key, awb, tenant: conv.tenant, conversation: conv._id, kind, payload }, $set: { status: 'PENDING' }, $inc: { attempts: 1 } },
        { upsert: true },
      );
      try {
        const res = await calls[kind](payload, key);
        await WriteLog.updateOne({ key }, { $set: { status: 'SUCCESS', response: res } });
        await addTimeline(conv, 'TMS_WRITE_OK', describeWrite(kind, payload), 'TMS');
        return res;
      } catch (err) {
        // Unknown outcome (timeout, 5xx after all retries): the write may have been applied. Ask the
        // TMS before telling the customer it failed.
        if (err.retriable) {
          try {
            const shipment = await client.getShipment(awb, apiKey);
            if (verifyApplied(kind, payload, shipment)) {
              const res = { reconciled: true, payment_link: shipment.payment_link || null };
              await WriteLog.updateOne({ key }, { $set: { status: 'SUCCESS', reconciled: true, response: res } });
              await addTimeline(conv, 'TMS_WRITE_OK', `${describeWrite(kind, payload)} (confirmed by lookup after lost response)`, 'TMS');
              return res;
            }
          } catch {
            /* TMS still down: fall through to failure */
          }
        }
        await WriteLog.updateOne({ key }, { $set: { status: 'FAILED', error: `${err.status || ''} ${err.code || err.message}` } });
        await addTimeline(conv, 'TMS_WRITE_FAILED', `${kind}: ${err.status || ''} ${err.code || err.message}`.trim(), 'TMS');
        throw err;
      }
    },
  };
}

function describeWrite(kind, p) {
  switch (kind) {
    case 'reattempt': return `Re-attempt scheduled for ${p.date}, ${p.slot}`;
    case 'address': return 'Delivery address updated';
    case 'prepaid': return 'Payment mode switched to prepaid, payment link issued';
    case 'rto': return 'RTO confirmed';
    case 'optout': return 'Customer opted out in TMS';
    default: return kind;
  }
}

// ---- starting a conversation -------------------------------------------------------------------

function optOutScope() {
  return process.env.OPTOUT_SCOPE === 'phone' ? 'phone' : 'shipment';
}

async function isOptedOut({ tenant, awb, phoneHash }) {
  if (await OptOut.exists({ tenant, awb })) return true;
  if (optOutScope() === 'phone' && phoneHash && (await OptOut.exists({ phoneHash }))) return true;
  return false;
}

/**
 * Starts the right conversation for an NDR event.
 * @param {object} ndr raw NDR object from the TMS
 * @param {{apiKey?: string, source?: string}} opts
 */
async function startConversation(ndr, { apiKey, source = 'ops' } = {}) {
  const key = apiKey || process.env.TMS_API_KEY;
  const tenant = tenantOf(key);
  const awb = ndr.awb;

  const existing = await Conversation.findOne({ tenant, awb, status: { $in: ['ACTIVE', 'HANDED_OFF'] } }).sort({ createdAt: -1 });
  if (existing) return { conversation: existing, created: false, messages: await Message.find({ conversation: existing._id, sender: { $in: ['AGENT', 'HUMAN'] } }).sort({ createdAt: 1 }) };

  const phone = ndr.customer?.phone || null;
  const phoneHash = phone ? sha256(phone) : null;
  if (await isOptedOut({ tenant, awb, phoneHash })) return { blocked: 'OPTED_OUT' };

  const language = normalizeLanguage(ndr.customer?.preferred_language);
  const brandCfg = getBrandConfig(ndr.brand);
  const reason = ndr.reason_code;
  const view = {
    name: String(ndr.customer?.name || 'there').split(' ')[0],
    brand: ndr.brand,
    reason,
    amount: ndr.cod_amount,
    city: ndr.address?.city,
    awb,
  };
  const opening = buildOpening({ ndr: view, language, brandCfg });

  const conv = await Conversation.create({
    awb,
    ndrId: ndr.ndr_id,
    tenant,
    source,
    ndr: {
      brand: ndr.brand,
      reasonCode: reason,
      customerName: ndr.customer?.name,
      city: ndr.address?.city,
      codAmount: ndr.cod_amount,
      paymentMode: ndr.payment_mode,
      attemptNo: ndr.attempt_no,
      attemptedAt: ndr.attempted_at ? new Date(ndr.attempted_at) : null,
    },
    phoneEnc: phone ? encrypt(phone) : null,
    phoneLast4: phone ? maskPhone(phone).slice(-4) : null,
    phoneHash,
    language: opening.language,
    state: newState(),
    chatToken: randomToken(12),
    keyEnc: apiKey && apiKey !== process.env.TMS_API_KEY ? encrypt(apiKey) : null,
  });

  if (ndr.attempted_at) // Sandbox clocks can run slightly ahead of ours; never record an event in the future.
  await addTimeline(conv, 'NDR_RECEIVED', `Delivery failed: ${reason}`, 'TMS', new Date(ndr.attempted_at ? Math.min(new Date(ndr.attempted_at).getTime(), Date.now()) : Date.now()));
  await addTimeline(conv, 'CONVERSATION_STARTED', `Opening message sent in ${opening.language} for ${reason}`, 'AGENT');
  const msg = await saveAgentMessage(conv, opening.text);
  await conv.save();
  return { conversation: conv, created: true, messages: [msg] };
}

// ---- customer message --------------------------------------------------------------------------

async function terminalReply(conv, text) {
  // STOP always works, in any state.
  const sig = analyze(text, { today: istDate() });
  if (sig.optOut && conv.status !== 'OPTED_OUT') {
    const adapter = makeTmsAdapter(conv);
    try {
      await adapter.write('optout', {}, `${conv._id}:optout`);
    } catch (err) {
      log.warn(`opt-out TMS write pending for ${conv.awb}: ${err.code || err.message}`);
    }
    await applyOptOut(conv);
    const reply = t(conv.language, 'opt_out_done');
    await saveAgentMessage(conv, reply);
    return [reply];
  }
  if (conv.status === 'OPTED_OUT') return []; // never message again
  if (conv.status === 'HANDED_OFF') {
    conv.unreadForOps += 1;
    return []; // a human owns this conversation now
  }
  if (conv.status === 'CLOSED') return [];
  if (conv.status === 'RESOLVED') {
    const reply = t(conv.language, 'already_done');
    await saveAgentMessage(conv, reply);
    return [reply];
  }
  return [];
}

async function applyOptOut(conv) {
  conv.status = 'OPTED_OUT';
  conv.optedOut = true;
  conv.outcome = 'OPTED_OUT';
  conv.resolvedAt = conv.resolvedAt || new Date();
  await OptOut.create({ tenant: conv.tenant, awb: conv.awb, phoneHash: conv.phoneHash });
  await addTimeline(conv, 'OPTED_OUT', 'Customer sent STOP. No further messages will be sent.', 'CUSTOMER');
}

/**
 * Handles one customer message and returns the agent replies once any TMS write-back has finished.
 */
function handleCustomerMessage(convId, text, { classifier = classify, channel = 'chat' } = {}) {
  if (!mongoose.Types.ObjectId.isValid(convId)) throw Object.assign(new Error('Invalid conversation id'), { statusCode: 400 });
  const clean = String(text ?? '').trim();
  if (!clean) throw Object.assign(new Error('Message text is required'), { statusCode: 400 });
  if (clean.length > 2000) throw Object.assign(new Error('Message too long'), { statusCode: 400 });

  const flightKey = `${convId}:${clean}`;
  if (inFlight.has(flightKey)) return inFlight.get(flightKey);

  const task = withLock(convId, async () => {
    const conv = await Conversation.findById(convId);
    if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });

    const inbound = await Message.create({ conversation: conv._id, sender: 'CUSTOMER', text: clean, channel });
    conv.lastCustomerMessageAt = inbound.createdAt;
    conv.lastMessageAt = inbound.createdAt;
    await addTimeline(conv, 'MESSAGE_IN', `Customer replied${channel === 'voice' ? ' on the call' : ''} (${clean.length} chars)`, 'CUSTOMER');

    let replies = [];
    if (conv.status !== 'ACTIVE') {
      replies = await terminalReply(conv, clean);
    } else {
      const tms = makeTmsAdapter(conv);
      const res = await step({
        state: conv.state,
        text: clean,
        language: conv.language,
        ndr: ndrView(conv),
        brandCfg: getBrandConfig(conv.ndr?.brandName || conv.ndr?.brand),
        convId: String(conv._id),
        today: istDate(),
        tms,
        classify: classifier,
      });
      conv.state = res.state;
      conv.markModified('state');
      conv.language = res.language;

      for (const ev of res.events) {
        if (ev.type === 'LLM_USAGE') {
          const u = JSON.parse(ev.detail);
          conv.cost.llmCalls += 1;
          conv.cost.llmTokens += (u.prompt || 0) + (u.completion || 0);
          continue;
        }
        await addTimeline(conv, ev.type, ev.detail, 'AGENT');
      }
      if (res.outcome) conv.outcome = res.outcome;
      if (res.status) {
        conv.status = res.status;
        if (res.status === 'RESOLVED') {
          conv.resolvedAt = new Date();
          await addTimeline(conv, 'RESOLVED', `Resolved: ${res.outcome}`, 'AGENT');
        }
        if (res.status === 'OPTED_OUT') await applyOptOut(conv);
        if (res.status === 'HANDED_OFF') {
          conv.handedOffAt = new Date();
          conv.handoffReason = res.handoffReason || 'AGENT_ESCALATION';
          conv.unreadForOps += 1;
        }
        if (res.status === 'CLOSED') conv.resolvedAt = new Date();
      }
      for (const r of res.replies) {
        await saveAgentMessage(conv, r, 'MESSAGE', channel);
        replies.push(r);
      }
      if (replies.length) await addTimeline(conv, 'MESSAGE_OUT', 'Agent replied', 'AGENT');
    }
    await conv.save();
    return { conversation_id: String(conv._id), status: conv.status, outcome: conv.outcome, messages: replies.map((text) => ({ text })) };
  });

  inFlight.set(flightKey, task);
  const clear = () => inFlight.delete(flightKey);
  task.then(clear, clear);
  return task;
}

// ---- reminders, escalation ---------------------------------------------------------------------

const REMINDER_AFTER_MS = () => (Number(process.env.REMINDER_AFTER_MINUTES) || 30) * 60000;
const ESCALATE_AFTER_MS = () => (Number(process.env.ESCALATE_AFTER_MINUTES) || 120) * 60000;

async function sendReminder(conv) {
  const reply = t(conv.language, 'reminder');
  await saveAgentMessage(conv, reply, 'REMINDER');
  conv.reminderSentAt = new Date();
  await addTimeline(conv, 'REMINDER_SENT', 'One reminder sent (no reply yet)', 'AGENT');
  await conv.save();
}

async function escalateNoReply(conv) {
  conv.status = 'HANDED_OFF';
  conv.handedOffAt = new Date();
  conv.handoffReason = 'NO_REPLY';
  conv.outcome = null;
  conv.unreadForOps += 1;
  await addTimeline(conv, 'ESCALATED', 'No reply after one reminder. Sent to the ops team.', 'SYSTEM');
  await conv.save();
}

/** Run by the scheduler. Exactly one reminder per conversation, then it goes to the ops team. */
async function runReminderScan(now = new Date()) {
  const awaiting = await Conversation.find({
    status: 'ACTIVE',
    optedOut: false,
    humanTakeover: false,
    source: { $ne: 'eval' },
    reminderSentAt: null,
    lastAgentMessageAt: { $lte: new Date(now - REMINDER_AFTER_MS()) },
  }).limit(100);
  let reminders = 0;
  for (const c of awaiting) {
    // only when the customer has not replied since our last message
    if (c.lastCustomerMessageAt && c.lastCustomerMessageAt >= c.lastAgentMessageAt) continue;
    const claimed = await Conversation.findOneAndUpdate({ _id: c._id, reminderSentAt: null, status: 'ACTIVE' }, { $set: { reminderSentAt: now } });
    if (!claimed) continue;
    await sendReminder(await Conversation.findById(c._id));
    reminders += 1;
  }

  const stale = await Conversation.find({
    status: 'ACTIVE',
    humanTakeover: false,
    source: { $ne: 'eval' },
    reminderSentAt: { $lte: new Date(now - ESCALATE_AFTER_MS()) },
  }).limit(100);
  let escalated = 0;
  for (const c of stale) {
    if (c.lastCustomerMessageAt && c.lastCustomerMessageAt >= c.reminderSentAt) continue;
    await escalateNoReply(c);
    escalated += 1;
  }
  return { reminders, escalated };
}

// ---- human takeover (ops console) --------------------------------------------------------------

async function takeover(convId, author = 'Ops') {
  return withLock(String(convId), async () => {
    const conv = await Conversation.findById(convId);
    if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });
    if (conv.status === 'OPTED_OUT') throw Object.assign(new Error('Customer has opted out'), { statusCode: 409 });
    conv.status = 'HANDED_OFF';
    conv.humanTakeover = true;
    conv.assignedTo = author;
    conv.handedOffAt = conv.handedOffAt || new Date();
    conv.handoffReason = conv.handoffReason || 'MANUAL_TAKEOVER';
    conv.unreadForOps = 0;
    await Message.create({ conversation: conv._id, sender: 'SYSTEM', kind: 'HANDOFF', text: `${author} from Dellivery support joined the chat` });
    await addTimeline(conv, 'HUMAN_TAKEOVER', `${author} took over the conversation`, 'OPS');
    await conv.save();
    return conv;
  });
}

async function humanReply(convId, text, author = 'Ops') {
  return withLock(String(convId), async () => {
    const conv = await Conversation.findById(convId);
    if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });
    if (conv.status === 'OPTED_OUT' || conv.optedOut) throw Object.assign(new Error('Customer has opted out. Messaging is blocked.'), { statusCode: 409 });
    if (!conv.humanTakeover) throw Object.assign(new Error('Take over the conversation first'), { statusCode: 409 });
    const m = await Message.create({ conversation: conv._id, sender: 'HUMAN', text: String(text).trim().slice(0, 2000), author });
    conv.lastAgentMessageAt = m.createdAt;
    conv.lastMessageAt = m.createdAt;
    conv.unreadForOps = 0;
    await addTimeline(conv, 'HUMAN_REPLY', `${author} replied`, 'OPS');
    await conv.save();
    return m;
  });
}

async function releaseToBot(convId, author = 'Ops') {
  return withLock(String(convId), async () => {
    const conv = await Conversation.findById(convId);
    if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });
    if (conv.status === 'OPTED_OUT') throw Object.assign(new Error('Customer has opted out'), { statusCode: 409 });
    conv.status = 'ACTIVE';
    conv.humanTakeover = false;
    conv.assignedTo = null;
    conv.state = newState();
    conv.markModified('state');
    conv.reminderSentAt = null;
    await addTimeline(conv, 'RELEASED_TO_BOT', `${author} handed the conversation back to the assistant`, 'OPS');
    await conv.save();
    return conv;
  });
}

async function resolveManually(convId, { note, author = 'Ops' } = {}) {
  return withLock(String(convId), async () => {
    const conv = await Conversation.findById(convId);
    if (!conv) throw Object.assign(new Error('Conversation not found'), { statusCode: 404 });
    conv.status = 'RESOLVED';
    conv.outcome = conv.outcome || 'HUMAN_RESOLVED';
    conv.resolvedAt = new Date();
    await addTimeline(conv, 'RESOLVED', `Marked resolved by ${author}${note ? `: ${String(note).slice(0, 120)}` : ''}`, 'OPS');
    await conv.save();
    return conv;
  });
}

module.exports = {
  startConversation,
  handleCustomerMessage,
  runReminderScan,
  sendReminder,
  escalateNoReply,
  takeover,
  humanReply,
  releaseToBot,
  resolveManually,
  addTimeline,
  makeTmsAdapter,
  tenantOf,
  defaultTenant,
  apiKeyFor,
};



