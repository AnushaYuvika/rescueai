const mongoose = require('mongoose');
const Conversation = require('../models/conversation.model');
const Message = require('../models/message.model');
const { handleCustomerMessage } = require('../services/conversationEngine');
const log = require('../lib/log');

// The customer channel: a WhatsApp-style web chat. The chat link carries an unguessable token.

const hits = new Map();
function limited(id) {
  const now = Date.now();
  const list = (hits.get(id) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(id, list);
  return list.length > 30;
}

async function authorize(req, res) {
  const { id } = req.params;
  const token = req.query.token || req.body?.token;
  if (!mongoose.Types.ObjectId.isValid(id) || !token) {
    res.status(404).json({ success: false, message: 'Chat not found' });
    return null;
  }
  const conv = await Conversation.findById(id);
  if (!conv || conv.chatToken !== String(token)) {
    res.status(404).json({ success: false, message: 'Chat not found' });
    return null;
  }
  return conv;
}

const view = (m) => ({ id: String(m._id), sender: m.sender, text: m.text, kind: m.kind, channel: m.channel, at: m.createdAt });

async function getChat(req, res) {
  const conv = await authorize(req, res);
  if (!conv) return;
  const filter = { conversation: conv._id };
  if (req.query.after) {
    const after = new Date(req.query.after);
    if (!Number.isNaN(after.getTime())) filter.createdAt = { $gt: after };
  }
  const messages = await Message.find(filter).sort({ createdAt: 1 }).limit(200).lean();
  res.json({
    success: true,
    chat: {
      brand: conv.ndr?.brand,
      reasonCode: conv.ndr?.reasonCode,
      outcome: conv.outcome,
      awb: conv.awb,
      language: conv.language,
      status: conv.status,
      humanTakeover: conv.humanTakeover,
      optedOut: conv.optedOut,
      customerFirstName: String(conv.ndr?.customerName || '').split(' ')[0],
    },
    messages: messages.map(view),
  });
}

async function postChatMessage(req, res) {
  const conv = await authorize(req, res);
  if (!conv) return;
  if (limited(String(conv._id))) return res.status(429).json({ success: false, message: 'Too many messages. Please wait a moment.' });
  try {
    const result = await handleCustomerMessage(String(conv._id), req.body?.text);
    res.json({ success: true, status: result.status, messages: result.messages });
  } catch (err) {
    log.error(`Chat message failed: ${err.code || err.message}`);
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Could not send your message. Please try again.' });
  }
}

module.exports = { getChat, postChatMessage };

