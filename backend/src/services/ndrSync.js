const { Ndr } = require('../models/support.models');
const Conversation = require('../models/conversation.model');
const { getTmsClient } = require('../tms/client');
const { encrypt, decrypt, sha256 } = require('../lib/crypto');
const { maskPhone } = require('../lib/pii');
const { tenantOf, startConversation, addTimeline } = require('./conversationEngine');
const log = require('../lib/log');

function toDoc(n, tenant) {
  const phone = n.customer?.phone;
  return {
    tenant,
    ndrId: n.ndr_id,
    awb: n.awb,
    brand: n.brand,
    reasonCode: n.reason_code,
    courierRemark: n.courier_remark,
    attemptNo: n.attempt_no,
    attemptedAt: n.attempted_at ? new Date(n.attempted_at) : null,
    paymentMode: n.payment_mode,
    codAmount: n.cod_amount,
    customerName: n.customer?.name,
    phoneEnc: phone ? encrypt(phone) : null,
    phoneLast4: phone ? maskPhone(phone).slice(-4) : null,
    phoneHash: phone ? sha256(phone) : null,
    preferredLanguage: n.customer?.preferred_language || null,
    city: n.address?.city,
    status: n.status || 'open',
    lastSyncedAt: new Date(),
  };
}

function toRaw(doc) {
  return {
    ndr_id: doc.ndrId,
    awb: doc.awb,
    brand: doc.brand,
    reason_code: doc.reasonCode,
    attempt_no: doc.attemptNo,
    attempted_at: doc.attemptedAt,
    payment_mode: doc.paymentMode,
    cod_amount: doc.codAmount,
    customer: { name: doc.customerName, phone: decrypt(doc.phoneEnc), preferred_language: doc.preferredLanguage },
    address: { city: doc.city },
  };
}

/** Pull NDRs from the TMS (paginated) into the local feed. */
async function syncNdrs({ maxPages = Number(process.env.NDR_POLL_MAX_PAGES) || 10, apiKey } = {}) {
  const key = apiKey || process.env.TMS_API_KEY;
  const tenant = tenantOf(key);
  const records = await getTmsClient().listAllNdrs({ apiKey: key, maxPages });
  if (!records.length) return { fetched: 0, inserted: 0 };
  const ops = records.map((n) => {
    const doc = toDoc(n, tenant);
    return { updateOne: { filter: { tenant, ndrId: n.ndr_id }, update: { $set: doc }, upsert: true } };
  });
  const res = await Ndr.bulkWrite(ops, { ordered: false });
  return { fetched: records.length, inserted: res.upsertedCount || 0 };
}

async function syncByAwb(awb, apiKey) {
  const key = apiKey || process.env.TMS_API_KEY;
  const raw = await getTmsClient().getNdrByAwb(awb, { apiKey: key });
  if (!raw) return null;
  const tenant = tenantOf(key);
  return Ndr.findOneAndUpdate({ tenant, ndrId: raw.ndr_id }, { $set: toDoc(raw, tenant) }, { upsert: true, new: true });
}

/** Start a conversation for a stored NDR and link it back. */
async function contactNdr(doc, { source = 'ops' } = {}) {
  const result = await startConversation(toRaw(doc), { source, apiKey: process.env.TMS_API_KEY });
  if (result.conversation) {
    await Ndr.updateOne({ _id: doc._id }, { $set: { conversation: result.conversation._id } });
  }
  return result;
}

/** Brief: reach every NDR customer fast. Capped per cycle so a backlog does not flood customers. */
async function autoContact({ max = Number(process.env.AUTO_CONTACT_MAX) || 5 } = {}) {
  const pending = await Ndr.find({ tenant: tenantOf(process.env.TMS_API_KEY || ''), conversation: null, status: 'open' })
    .sort({ attemptedAt: -1 })
    .limit(max);
  let started = 0;
  for (const doc of pending) {
    const r = await contactNdr(doc, { source: 'poll' });
    if (r.created) started += 1;
    else if (r.blocked) await Ndr.updateOne({ _id: doc._id }, { $set: { status: 'opted_out' } });
  }
  return started;
}

async function handleWebhook(awb) {
  const doc = await syncByAwb(awb);
  if (doc && process.env.AUTO_CONTACT === 'true' && !doc.conversation) await contactNdr(doc, { source: 'webhook' });
  return doc;
}

module.exports = { syncNdrs, syncByAwb, contactNdr, autoContact, handleWebhook, toRaw };
