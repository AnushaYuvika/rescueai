const mongoose = require('mongoose');

// Per-shipment timeline: every event that touches a shipment, in order (M4).
// `detail` never carries phone numbers or full addresses.
const timelineSchema = new mongoose.Schema(
  {
    awb: { type: String, required: true, index: true },
    tenant: { type: String, index: true },
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', index: true },
    type: { type: String, required: true },
    detail: { type: String, default: '' },
    actor: { type: String, enum: ['SYSTEM', 'AGENT', 'CUSTOMER', 'OPS', 'TMS'], default: 'SYSTEM' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false },
);

timelineSchema.index({ awb: 1, at: 1 });

module.exports = mongoose.model('TimelineEvent', timelineSchema);
