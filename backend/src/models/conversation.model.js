const mongoose = require('mongoose');

const STATUSES = ['ACTIVE', 'RESOLVED', 'OPTED_OUT', 'HANDED_OFF', 'CLOSED'];
const OUTCOMES = [
  'RESCHEDULED',
  'ADDRESS_UPDATED',
  'PREPAID_SWITCHED',
  'RTO_CONFIRMED',
  'OPTED_OUT',
  'CLOSED_ABUSE',
  'NO_REPLY_ESCALATED',
  'HUMAN_RESOLVED',
];

const conversationSchema = new mongoose.Schema(
  {
    awb: { type: String, required: true, index: true },
    ndrId: { type: String, required: true },
    tenant: { type: String, index: true }, // short hash of the TMS key the shipment belongs to
    source: { type: String, enum: ['eval', 'ops', 'demo', 'poll', 'webhook'], default: 'ops', index: true },

    // Snapshot of the NDR at contact time. Phone is stored encrypted, never in logs or LLM prompts.
    ndr: {
      brand: String,
      reasonCode: String,
      customerName: String,
      city: String,
      codAmount: Number,
      paymentMode: String,
      attemptNo: Number,
      attemptedAt: Date,
    },
    phoneEnc: { type: String, default: null },
    phoneLast4: { type: String, default: null },
    phoneHash: { type: String, default: null },

    status: { type: String, enum: STATUSES, default: 'ACTIVE', index: true },
    outcome: { type: String, enum: [...OUTCOMES, null], default: null },
    language: { type: String, enum: ['English', 'Hindi', 'Hinglish', 'Tamil'], default: 'English' },
    optedOut: { type: Boolean, default: false },

    // Dialog state machine (see agent/dialog.js)
    state: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

    // Customer chat access (the chat URL carries this token)
    chatToken: { type: String, index: true },
    keyEnc: { type: String, default: null }, // per-conversation TMS key (eval), encrypted

    // Timing, for the metrics
    firstContactAt: { type: Date, default: Date.now },
    lastCustomerMessageAt: { type: Date, default: null },
    lastAgentMessageAt: { type: Date, default: null },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    resolvedAt: { type: Date, default: null },
    reminderSentAt: { type: Date, default: null },

    // Human takeover
    humanTakeover: { type: Boolean, default: false },
    handedOffAt: { type: Date, default: null },
    handoffReason: { type: String, default: null },
    assignedTo: { type: String, default: null },
    unreadForOps: { type: Number, default: 0 },

    // Cost tracking (₹ per rescued shipment)
    cost: {
      agentMessages: { type: Number, default: 0 },
      llmCalls: { type: Number, default: 0 },
      llmTokens: { type: Number, default: 0 },
    },

    // Voice bonus
    voiceCallSid: { type: String, default: null },
    voiceCallStatus: { type: String, default: null },
    voiceCallDuration: { type: Number, default: 0 },
    voiceCallAttemptedAt: { type: Date, default: null },
    voiceCallUpdatedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

conversationSchema.index({ tenant: 1, awb: 1 });
conversationSchema.index({ status: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
module.exports.STATUSES = STATUSES;
module.exports.OUTCOMES = OUTCOMES;
