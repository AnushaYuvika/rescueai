const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
    sender: { type: String, enum: ['CUSTOMER', 'AGENT', 'HUMAN', 'SYSTEM'], required: true },
    text: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['MESSAGE', 'REMINDER', 'HANDOFF', 'NOTE'], default: 'MESSAGE' },
    author: { type: String, default: null }, // ops user name for HUMAN messages
    channel: { type: String, enum: ['chat', 'voice'], default: 'chat' },
  },
  { timestamps: true },
);

messageSchema.index({ conversation: 1, createdAt: 1 });

module.exports = mongoose.model('Message', messageSchema);

